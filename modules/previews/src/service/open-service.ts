import type { PreviewsContext } from '../core/create-context.ts';
import { startWake } from '../machine/start-wake.ts';
import type { Machine, PreviewError, PreviewRecord } from '../types.ts';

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
    const decided = await runServiceCheck(ctx, id, service);

    return decided;
  });

  if (checked.kind !== 'checked') {
    return checked;
  }

  const readied = await readAwakeTarget(ctx, checked);

  if (readied.kind !== 'ok') {
    checked.release();
  }

  return readied;
}

interface Checked {
  readonly kind: 'checked';
  readonly record: PreviewRecord;
  readonly release: () => void;
}

async function runServiceCheck(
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

  return { kind: 'checked', record, release: ctx.operations.addUse(id) };
}

async function readAwakeTarget(ctx: PreviewsContext, checked: Checked): Promise<OpenedService> {
  const record = checked.record;
  const running = ctx.operations.find(record.id);

  const machine = await readMachine(ctx, record.machineName);

  if (machine === undefined) {
    return { kind: 'not-running' };
  }

  if (machine.state === 'asleep' || running?.kind === 'wake') {
    const wake = running?.kind === 'wake' ? running : startWake(ctx, record);

    const outcome = await wake.done;

    if (outcome === 'no-room') {
      return { kind: 'machine-no-room' };
    }
  }

  return {
    kind: 'ok',
    target: {
      record,
      machine,
      commit: record.composeCommit ?? record.commit,
      release: () => {
        checked.release();
      },
    },
  };
}

async function readMachine(ctx: PreviewsContext, name: string): Promise<Machine | undefined> {
  const machines = await ctx.machines.list();

  return machines.find((machine) => machine.name === name);
}
