import { queueRetryMs, roomIdleMs, unknownRetryMs } from '../constants.ts';
import type { PreviewsContext } from '../core/create-context.ts';
import { createDeadline } from '../core/create-deadline.ts';
import type { EnsureResult, Machine, MachineSpec } from '../types.ts';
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

  // The deadline had passed before the host was asked.
  | { kind: 'late' }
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

    if (ctx.clock.now() >= request.deadlineMs) {
      return { kind: 'late' };
    }

    const result = await ensureBeforeDeadline(ctx, request);

    if (request.signal.aborted) {
      return { kind: 'stopped' };
    }

    if (result.kind === 'awake' || (result.kind === 'no-room' && result.of === 'disk')) {
      return result;
    }

    if (result.kind === 'unknown' && ctx.clock.now() >= request.deadlineMs) {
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

// The port takes no signal, so a host that never answers is left behind at the deadline or on abort,
// with an outcome it may still reach. A machine it makes late is reused or swept like any other.
async function ensureBeforeDeadline(
  ctx: PreviewsContext,
  request: EnsureRequest,
): Promise<EnsureResult> {
  const deadline = createDeadline(ctx.clock, request.deadlineMs - ctx.clock.now(), request.signal);
  const gaveUp = Promise.withResolvers<EnsureResult>();

  const giveUp = () => {
    gaveUp.resolve({ kind: 'unknown' });
  };

  deadline.signal.addEventListener('abort', giveUp, { once: true });

  try {
    return await Promise.race([ctx.machines.ensure(request.spec), gaveUp.promise]);
  } finally {
    deadline.cancel();
    deadline.signal.removeEventListener('abort', giveUp);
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
