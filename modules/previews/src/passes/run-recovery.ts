import type { PreviewsContext } from '../core/create-context.ts';
import { startDeploy } from '../deploy/start-deploy.ts';
import { findRepoConfig } from '../find-repo-config.ts';
import { endPreview } from '../preview/end-preview.ts';
import type { PreviewRecord } from '../types.ts';
import { removeOrphanMachines } from './remove-orphan-machines.ts';

// What the service does when it starts: applies the config, runs once more each deploy that a stop
// cut off, and deletes the machines that no preview owns.
export async function runRecovery(ctx: PreviewsContext): Promise<void> {
  const records = await ctx.store.list();

  for (const record of records) {
    try {
      await runRecordRecovery(ctx, record);
    } catch (error) {
      ctx.log(`could not recover ${record.id}: ${String(error)}`);
    }
  }

  try {
    await removeOrphanMachines(ctx);
  } catch (error) {
    ctx.log(`could not delete orphan machines: ${String(error)}`);
  }
}

async function runRecordRecovery(ctx: PreviewsContext, record: PreviewRecord): Promise<void> {
  const repoConfig = findRepoConfig(ctx.config.repos, record.repo);

  if (repoConfig === null) {
    await endPreview(ctx, record.id, 'repo-removed');

    return;
  }

  const secrets = repoConfig.secrets ?? [];

  if (record.work === null) {
    await applySecrets(ctx, record, secrets);

    return;
  }

  if (record.work.isInterrupted) {
    await ctx.store.update(record.id, {
      work: null,
      failure: {
        commit: record.work.commit,
        step: record.work.step,
        message: 'The service stopped twice during this deploy.',
      },
    });

    return;
  }

  await ctx.store.update(record.id, {
    work: {
      ...record.work,
      step: 'read-compose',
      phase: 'queued',
      isInterrupted: true,
      queuedAtMs: ctx.clock.now(),
    },
  });

  startDeploy(ctx, record.id);
}

// A changed list of secrets reaches the machine at once, which revokes what the config dropped. The
// machine then sleeps, so the next open applies the change to the stack.
async function applySecrets(
  ctx: PreviewsContext,
  record: PreviewRecord,
  secrets: readonly string[],
): Promise<void> {
  if (secrets.toSorted().join('\n') === record.secrets.toSorted().join('\n')) {
    return;
  }

  const machines = await ctx.machines.list();

  const hasMachine = machines.some((machine) => machine.name === record.machineName);

  if (hasMachine && record.app !== null) {
    const result = await ctx.machines.ensure({
      name: record.machineName,
      port: record.app.port,
      secrets,
    });

    if (result.kind !== 'awake') {
      ctx.log(`could not change the secrets of ${record.id}: ${result.kind}`);

      return;
    }

    await ctx.machines.sleep(record.machineName);
  }

  await ctx.store.update(record.id, { secrets });
}
