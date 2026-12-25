import { wakeLimitMs } from '../constants.ts';
import type { PreviewsContext } from '../core/create-context.ts';
import { findRepoConfig } from '../find-repo-config.ts';
import { formatErrorName } from '../format-error-name.ts';
import { hasChangedSecrets } from '../machine/has-changed-secrets.ts';
import { runEnsureWithRoom } from '../machine/run-ensure-with-room.ts';
import type { PreviewRecord } from '../types.ts';

// Brings each machine to its repo's secrets and puts it to sleep, and tries again until the host
// confirms both. A preview with a machine keeps its old list until a wake or a deploy runs the new
// one, so the next open applies the change to the stack.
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

    if (record.end !== null || !hasChangedSecrets(ctx.config.repos, record)) {
      return null;
    }

    const secrets = findRepoConfig(ctx.config.repos, record.repo)?.secrets ?? [];

    if (ctx.hostSecrets.get(id) === JSON.stringify(secrets)) {
      return null;
    }

    const done = ctx.operations.start(id, 'sleep', async (signal) => {
      await writeSecrets(ctx, record, secrets, signal);

      return 'done';
    });

    return { done };
  });

  await started?.done;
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

    // the stack's containers still hold the old values until an `up` succeeds, so the record keeps
    // the old list
    ctx.hostSecrets.set(record.id, JSON.stringify(secrets));
  } else {
    await ctx.store.update(record.id, { secrets });
  }

  ctx.changes.notify(record.id);
}
