import type { PreviewsContext } from '../core/create-context.ts';
import { hasChangedSecrets } from '../machine/has-changed-secrets.ts';
import { readMachines } from '../machine/read-machines.ts';
import { startWake } from '../machine/start-wake.ts';
import type { Machine, PreviewError, PreviewRecord, WakeOutcome } from '../types.ts';

export interface ServiceTarget {
  readonly record: PreviewRecord;
  readonly machine: Machine;
  readonly commit: string;

  // Ends the use, so the preview can sleep again. Call it once.
  readonly release: () => void;
}

export type OpenedService = { kind: 'ok'; target: ServiceTarget } | PreviewError;

// Readies a Compose service for a command or a log read: checks that there is a stack with that
// service, wakes a sleeping one, and holds the preview awake until released.
export async function openService(
  ctx: PreviewsContext,
  id: string,
  service: string,
): Promise<OpenedService> {
  const checked = await ctx.operations.withDecision(id, async () => {
    const decided = await runServiceDecision(ctx, id, service);

    return decided;
  });

  if (checked.kind !== 'checked') {
    return checked;
  }

  let isHeld = false;

  try {
    const outcome = await checked.wake?.done;

    if (outcome === 'no-room') {
      return { kind: 'machine-no-room' };
    }

    // a later call goes through, so a caller can read the logs of the stack that failed to wake
    if (outcome === 'failed') {
      const current = await ctx.store.read(id);

      return { kind: current?.end === null ? 'not-running' : 'preview-ended' };
    }

    isHeld = true;

    return { kind: 'ok', target: checked.target };
  } finally {
    if (!isHeld) {
      checked.target.release();
    }
  }
}

interface Checked {
  readonly kind: 'checked';
  readonly target: ServiceTarget;
  readonly wake: { readonly done: Promise<WakeOutcome> } | undefined;
}

// Runs as one decision about the preview, so two callers can't both start a wake.
async function runServiceDecision(
  ctx: PreviewsContext,
  id: string,
  service: string,
): Promise<Checked | PreviewError> {
  const running = ctx.operations.find(id);

  if (running?.kind === 'sleep') {
    await running.done;
  }

  const record = await ctx.store.read(id);

  if (record === null) {
    return { kind: 'preview-not-found' };
  }

  if (record.end !== null) {
    return { kind: 'preview-ended' };
  }

  if (record.work !== null) {
    return { kind: 'busy', status: record.work.phase };
  }

  if (!record.isBuilt || record.app === null) {
    return { kind: 'not-running' };
  }

  if (!record.app.services.includes(service)) {
    return { kind: 'service-not-found', services: record.app.services };
  }

  await ctx.store.update(id, { lastUsedAtMs: ctx.clock.now() });

  // a deploy that just saved its outcome may still be on its way out
  const leaving = ctx.operations.find(id);

  if (leaving?.kind === 'deploy') {
    await leaving.done;
  }

  const machines = await readMachines(ctx);

  const machine = machines?.find((candidate) => candidate.name === record.machineName);

  if (machine === undefined) {
    return { kind: 'not-running' };
  }

  const release = ctx.operations.addUse(id);

  return {
    kind: 'checked',
    target: { record, machine, commit: record.composeCommit ?? record.commit, release },
    wake: startNeededWake(ctx, record, machine),
  };
}

// The wake to await: the one that runs, or a new one for a sleeping machine or for secrets that
// changed, which a wake applies.
function startNeededWake(
  ctx: PreviewsContext,
  record: PreviewRecord,
  machine: Machine,
): { readonly done: Promise<WakeOutcome> } | undefined {
  const running = ctx.operations.find(record.id);

  if (running?.kind === 'wake') {
    return running;
  }

  return machine.state === 'asleep' || hasChangedSecrets(ctx.config.repos, record)
    ? startWake(ctx, record)
    : undefined;
}
