import { match } from 'ts-pattern';
import type { PreviewsContext } from '../core/create-context.ts';
import { removeMachine } from '../machine/remove-machine.ts';
import { sleepStaleMachine } from '../machine/sleep-stale-machine.ts';
import type { DeployWork, PreviewPatch, WakeOutcome } from '../types.ts';
import { runDeploySteps } from './run-deploy-steps.ts';
import type { StepsOutcome } from './run-deploy-steps.ts';

// Starts the queued deploy of a preview in the background. The caller checks that nothing else
// runs for the preview.
export function startDeploy(ctx: PreviewsContext, id: string): void {
  const done = ctx.operations.start(id, 'deploy', async (signal) => {
    const outcome = await runDeploy(ctx, id, signal);

    return outcome;
  });

  ctx.background.run(`deploy ${id}`, () => done);
}

async function runDeploy(
  ctx: PreviewsContext,
  id: string,
  signal: AbortSignal,
): Promise<WakeOutcome> {
  const record = await ctx.store.read(id);

  if (record?.work === null || record === null || record.end !== null) {
    return 'done';
  }

  ctx.log(`deploy of ${id} started at commit ${record.work.commit}`);

  let work: DeployWork = record.work;

  for (;;) {
    const outcome = await runDeploySteps(ctx, { id, work, signal });

    if (outcome.kind === 'interrupted' && !work.isInterrupted) {
      ctx.log(`deploy of ${id} was interrupted at ${outcome.step}, and runs once more`);

      work = buildRetry(work, ctx.clock.now());

      await ctx.store.update(id, { work });

      continue;
    }

    await writeOutcome(ctx, id, work, outcome);

    return 'done';
  }
}

// The same deploy from its first step, with its one retry used up. It queues anew, so a long first
// attempt leaves it a full wait for a machine.
function buildRetry(work: DeployWork, nowMs: number): DeployWork {
  return { ...work, step: 'read-compose', phase: 'queued', isInterrupted: true, queuedAtMs: nowMs };
}

// Records how a deploy ended, and cleans up after one that lost its preview.
async function writeOutcome(
  ctx: PreviewsContext,
  id: string,
  work: DeployWork,
  outcome: StepsOutcome,
): Promise<void> {
  const nowMs = ctx.clock.now();

  const patch = match(outcome)
    .returnType<PreviewPatch | null>()
    .with({ kind: 'ok' }, () => ({
      work: null,
      failure: null,
      deployedCommit: work.commit,
      stackCommit: work.commit,
      lastUsedAtMs: nowMs,
    }))
    .with({ kind: 'failed' }, { kind: 'interrupted' }, (failed) => ({
      work: null,
      failure: { commit: work.commit, step: failed.step, message: failed.message },
      lastUsedAtMs: nowMs,
    }))
    .with({ kind: 'stopped' }, () => null)
    .exhaustive();

  // a stopped deploy gives way to what stopped it, which may be running the machine by now
  if (outcome.kind === 'failed' || outcome.kind === 'interrupted') {
    await sleepLiveMachine(ctx, id);
  }

  const written = patch === null ? null : await ctx.store.update(id, patch);
  const unwritten = written === null ? await ctx.store.read(id) : null;
  const current = written ?? unwritten;

  if (current !== null && current.end !== null) {
    await removeMachine(ctx, current.machineName);
  }

  if (patch !== null) {
    ctx.log(`deploy of ${id} finished: ${outcome.kind}`);
  }

  ctx.changes.notify(id);
}

// Sleeps the machine of a failed deploy that may hold a removed secret. It runs before the failure
// is written, so a store that rejects the write leaves no such machine awake.
async function sleepLiveMachine(ctx: PreviewsContext, id: string): Promise<void> {
  const record = await ctx.store.read(id);

  if (record !== null && record.end === null) {
    await sleepStaleMachine(ctx, record);
  }
}
