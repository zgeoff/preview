import { wakeLimitMs } from '../constants.ts';
import type { PreviewsContext } from '../core/create-context.ts';
import { createDeadline } from '../core/create-deadline.ts';
import { findRepoConfig } from '../find-repo-config.ts';
import { formatErrorName } from '../format-error-name.ts';
import type { PreviewRecord, WakeOutcome } from '../types.ts';
import { hasChangedSecrets } from './has-changed-secrets.ts';
import { removeMachine } from './remove-machine.ts';
import { runCompose } from './run-compose.ts';
import { runEnsureWithRoom } from './run-ensure-with-room.ts';
import { sleepStaleMachine } from './sleep-stale-machine.ts';
import { waitForHealth } from './wait-for-health.ts';

// Wakes a preview's machine and stack, keeping its volumes. The health check counts only for a
// stack that a deploy passed.
export async function runWake(
  ctx: PreviewsContext,
  record: PreviewRecord,
  signal: AbortSignal,
): Promise<WakeOutcome> {
  const deadline = createDeadline(ctx.clock, wakeLimitMs, signal);

  const outcome = await runWakeSteps(ctx, record, deadline.signal);

  deadline.cancel();

  const current = await ctx.store.read(record.id);

  if (current?.end !== null) {
    await removeMachine(ctx, record.machineName);

    return 'failed';
  }

  // before the write, so a store that rejects it leaves no machine awake with a removed secret
  if (!signal.aborted && outcome !== 'done') {
    await sleepStaleMachine(ctx, current);
  }

  if (!signal.aborted && record.stackCommit !== null) {
    await writeWakeResult(ctx, current, outcome);
  }

  ctx.changes.notify(record.id);

  return outcome;
}

async function runWakeSteps(
  ctx: PreviewsContext,
  record: PreviewRecord,
  signal: AbortSignal,
): Promise<WakeOutcome> {
  const app = record.app;

  if (app === null) {
    return 'failed';
  }

  const deadlineMs = ctx.clock.now() + wakeLimitMs;
  const secrets = findRepoConfig(ctx.config.repos, record.repo)?.secrets ?? [];

  try {
    const ensured = await runEnsureWithRoom(ctx, {
      spec: { name: record.machineName, port: app.port, secrets },
      signal,
      deadlineMs,
    });

    if (ensured.kind !== 'awake') {
      return ensured.kind === 'no-room' ? 'no-room' : 'failed';
    }

    const exitCode = await runCompose(ctx.machines, {
      machineName: record.machineName,
      args: ['up', '--detach', '--wait'],
      url: ensured.machine.url,
      commit: record.composeCommit ?? record.commit,
      signal,
    });

    if (exitCode !== 0) {
      return 'failed';
    }

    // only now do the stack's containers run with the config's list. Until then each command and
    // log read wakes the stack again, so none reaches a container that holds a removed value
    if (hasChangedSecrets(ctx.config.repos, record)) {
      await ctx.store.update(record.id, { secrets });
    }

    if (record.stackCommit === null) {
      return 'done';
    }

    const isHealthy = await waitForHealth(ctx, {
      url: ensured.machine.url,
      health: app.health,
      deadlineMs,
      signal,
    });

    return isHealthy ? 'done' : 'failed';
  } catch (error) {
    ctx.log(`wake of ${record.id} failed: ${formatErrorName(error)}`);

    return 'failed';
  }
}

async function writeWakeResult(
  ctx: PreviewsContext,
  record: PreviewRecord,
  outcome: WakeOutcome,
): Promise<void> {
  if (outcome === 'failed' && record.stackCommit !== null) {
    await ctx.store.update(record.id, {
      failure: {
        commit: record.stackCommit,
        step: 'wake',
        message: 'The app was not healthy 60 seconds after the wake.',
      },
    });
  }

  if (outcome === 'done') {
    await ctx.store.update(record.id, {
      lastUsedAtMs: ctx.clock.now(),
      ...(record.failure?.step === 'wake' ? { failure: null } : {}),
    });
  }
}
