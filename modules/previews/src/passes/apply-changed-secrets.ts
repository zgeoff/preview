import { wakeLimitMs } from '../constants.ts';
import type { PreviewsContext } from '../core/create-context.ts';
import { findRepoConfig } from '../find-repo-config.ts';
import { formatErrorName } from '../format-error-name.ts';
import { runEnsureWithRoom } from '../machine/run-ensure-with-room.ts';
import type { PreviewRecord } from '../types.ts';

// Brings each machine to its repo's list of secrets, which revokes what the config dropped, and
// puts it to sleep, so the next open applies the change to the stack. A preview keeps its old list
// until the host confirms both, so a later pass tries again.
export async function applyChangedSecrets(ctx: PreviewsContext): Promise<void> {
  const records = await ctx.store.list();

  for (const record of records) {
    try {
      await applySecretsTo(ctx, record.id);
    } catch (error) {
      ctx.log(`could not change the secrets of ${record.id}: ${formatErrorName(error)}`);
    }
  }
}

async function applySecretsTo(ctx: PreviewsContext, id: string): Promise<void> {
  const started = await ctx.operations.withDecision(id, async () => {
    const record = await ctx.store.read(id);

    // a deploy brings its own list, and a preview in use is left for a later pass
    if (record === null || record.work !== null || ctx.operations.collectBusyIDs().has(id)) {
      return null;
    }

    const secrets = findRepoConfig(ctx.config.repos, record.repo)?.secrets;

    if (record.end !== null || isSameList(secrets ?? [], record.secrets)) {
      return null;
    }

    const done = ctx.operations.start(id, 'sleep', async (signal) => {
      await writeSecrets(ctx, record, secrets ?? [], signal);

      return 'done';
    });

    return { done };
  });

  await started?.done;
}

function isSameList(left: readonly string[], right: readonly string[]): boolean {
  return left.toSorted().join('\n') === right.toSorted().join('\n');
}

async function writeSecrets(
  ctx: PreviewsContext,
  record: PreviewRecord,
  secrets: readonly string[],
  signal: AbortSignal,
): Promise<void> {
  const machines = await ctx.machines.list();

  const hasMachine = machines.some((machine) => machine.name === record.machineName);

  // a machine that never got to a build holds nothing to keep, and its port is unknown
  if (hasMachine && record.app === null) {
    await ctx.machines.remove(record.machineName);
  }

  if (hasMachine && record.app !== null) {
    const ensured = await runEnsureWithRoom(ctx, {
      spec: { name: record.machineName, port: record.app.port, secrets },
      signal,
      deadlineMs: ctx.clock.now() + wakeLimitMs,
    });

    if (ensured.kind !== 'awake') {
      ctx.log(`could not change the secrets of ${record.id}: ${ensured.kind}`);

      return;
    }

    const slept = await ctx.machines.sleep(record.machineName);

    if (slept.kind !== 'asleep') {
      ctx.log(`could not change the secrets of ${record.id}: the machine would not sleep`);

      return;
    }
  }

  await ctx.store.update(record.id, { secrets });

  ctx.changes.notify(record.id);
}
