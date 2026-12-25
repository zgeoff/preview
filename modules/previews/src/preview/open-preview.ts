import { openProbeMs } from '../constants.ts';
import type { PreviewsContext } from '../core/create-context.ts';
import { createDeadline } from '../core/create-deadline.ts';
import { startDeploy } from '../deploy/start-deploy.ts';
import { hasChangedSecrets } from '../machine/has-changed-secrets.ts';
import { probeHealth } from '../machine/probe-health.ts';
import { readMachines } from '../machine/read-machines.ts';
import { startWake } from '../machine/start-wake.ts';
import type { Machine, PreviewRecord, PreviewResult, WakeOutcome } from '../types.ts';
import { pickOpenAction } from './pick-open-action.ts';
import { readPreviewView } from './read-preview-view.ts';

// Makes a preview run its commit. It joins a deploy or a wake in progress, and returns after a
// wake, so it can say that the host had no room.
export async function openPreview(ctx: PreviewsContext, id: string): Promise<PreviewResult> {
  const decision = await ctx.operations.withDecision(id, async () => {
    const decided = await runOpenDecision(ctx, id);

    return decided;
  });

  if (decision.kind === 'preview-not-found' || decision.kind === 'preview-ended') {
    return decision;
  }

  if (decision.kind === 'waking') {
    const outcome = await decision.done;

    if (outcome === 'no-room') {
      return { kind: 'machine-no-room' };
    }
  }

  const record = await ctx.store.read(id);

  if (record === null) {
    return { kind: 'preview-not-found' };
  }

  const preview = await readPreviewView(ctx, record);

  return { kind: 'ok', preview };
}

type Decision =
  | { kind: 'preview-not-found' }
  | { kind: 'preview-ended' }
  | { kind: 'settled' }
  | { kind: 'waking'; done: Promise<WakeOutcome> };

async function runOpenDecision(ctx: PreviewsContext, id: string): Promise<Decision> {
  const running = ctx.operations.find(id);

  if (running?.kind === 'sleep') {
    await running.done;
  }

  const record = await ctx.store.update(id, { lastUsedAtMs: ctx.clock.now() });

  if (record === null) {
    const ended = await ctx.store.read(id);

    return ended === null ? { kind: 'preview-not-found' } : { kind: 'preview-ended' };
  }

  const current = ctx.operations.find(id);

  if (current !== undefined) {
    return current.kind === 'wake' ? { kind: 'waking', done: current.done } : { kind: 'settled' };
  }

  const machines = await readMachines(ctx);

  if (machines === null) {
    throw new Error('the machine host did not answer');
  }

  const machine = machines.find((candidate) => candidate.name === record.machineName);
  const action = pickOpenAction(record, machine, hasChangedSecrets(ctx.config.repos, record));

  if (action === 'deploy') {
    await writeDeploy(ctx, record);

    return { kind: 'settled' };
  }

  if (action === 'join') {
    return { kind: 'settled' };
  }

  if (action === 'probe') {
    const isHealthy = await probeRunning(ctx, record, machine);

    if (isHealthy) {
      return { kind: 'settled' };
    }
  }

  return { kind: 'waking', done: startWake(ctx, record).done };
}

async function writeDeploy(ctx: PreviewsContext, record: PreviewRecord): Promise<void> {
  const queued = await ctx.store.update(record.id, {
    failure: null,
    work: {
      commit: record.commit,
      step: 'read-compose',
      phase: 'queued',
      isInterrupted: false,
      queuedAtMs: ctx.clock.now(),
    },
  });

  if (queued !== null) {
    startDeploy(ctx, record.id);
  }
}

async function probeRunning(
  ctx: PreviewsContext,
  record: PreviewRecord,
  machine: Machine | undefined,
): Promise<boolean> {
  if (record.app === null || machine === undefined) {
    return false;
  }

  const deadline = createDeadline(ctx.clock, openProbeMs);
  const address = { url: machine.url, health: record.app.health };

  const isHealthy = await probeHealth(ctx, address, deadline.signal);

  deadline.cancel();

  return isHealthy;
}
