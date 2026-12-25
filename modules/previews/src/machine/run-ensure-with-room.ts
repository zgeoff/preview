import { queueRetryMs, roomIdleMs, unknownRetryMs } from '../constants.ts';
import type { PreviewsContext } from '../core/create-context.ts';
import type { Machine, MachineSpec } from '../types.ts';
import { collectIdlePreviews } from './collect-idle-previews.ts';
import { sleepPreview } from './sleep-preview.ts';

export interface EnsureRequest {
  readonly spec: MachineSpec;
  readonly signal: AbortSignal;

  // Past this time on the clock the call gives up.
  readonly deadlineMs: number;

  // Called when no preview is idle. A request with none gives up at once.
  readonly onFull?: () => Promise<void>;
}

export type EnsureOutcome =
  | { kind: 'awake'; machine: Machine }
  | { kind: 'no-room'; of: 'memory' | 'disk' }
  | { kind: 'unknown' }
  | { kind: 'stopped' };

// Ensures a machine, putting the least recently used idle preview to sleep while the host has no
// memory for it.
export async function runEnsureWithRoom(
  ctx: PreviewsContext,
  request: EnsureRequest,
): Promise<EnsureOutcome> {
  for (;;) {
    if (request.signal.aborted) {
      return { kind: 'stopped' };
    }

    const result = await ctx.machines.ensure(request.spec);

    if (result.kind === 'awake' || (result.kind === 'no-room' && result.of === 'disk')) {
      return result;
    }

    if (result.kind === 'no-room') {
      const hasSlept = await sleepOldestIdle(ctx, request.spec.name);

      if (hasSlept) {
        continue;
      }

      if (request.onFull === undefined) {
        return result;
      }

      await request.onFull();
    }

    const retryMs = result.kind === 'unknown' ? unknownRetryMs : queueRetryMs;

    await ctx.clock.sleep(retryMs, request.signal);

    if (ctx.clock.now() >= request.deadlineMs) {
      return result;
    }
  }
}

async function sleepOldestIdle(ctx: PreviewsContext, ownName: string): Promise<boolean> {
  const records = await ctx.store.list();
  const machines = await ctx.machines.list();

  const idle = collectIdlePreviews({
    records: records.filter((record) => record.machineName !== ownName),
    machines,
    busyIDs: ctx.operations.collectBusyIDs(),
    nowMs: ctx.clock.now(),
    idleForMs: roomIdleMs,
  });

  for (const record of idle) {
    const isAsleep = await sleepPreview(ctx, record.id, roomIdleMs);

    if (isAsleep) {
      return true;
    }
  }

  return false;
}
