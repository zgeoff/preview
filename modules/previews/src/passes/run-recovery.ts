import type { PreviewsContext } from '../core/create-context.ts';
import { startDeploy } from '../deploy/start-deploy.ts';
import { findRepoConfig } from '../find-repo-config.ts';
import { formatErrorName } from '../format-error-name.ts';
import { endPreview } from '../preview/end-preview.ts';
import type { PreviewRecord } from '../types.ts';
import { applyChangedSecrets } from './apply-changed-secrets.ts';
import { removeOrphanMachines } from './remove-orphan-machines.ts';

// What the service does when it starts: applies the config, runs once more each deploy that a stop
// cut off, and deletes the machines that no preview owns.
export async function runRecovery(ctx: PreviewsContext): Promise<void> {
  const records = await ctx.store.list();

  for (const record of records) {
    try {
      await runRecordRecovery(ctx, record);
    } catch (error) {
      ctx.log(`could not recover ${record.id}: ${formatErrorName(error)}`);
    }
  }

  // after the loop, so it also reaches a deploy that the loop just failed
  await applyChangedSecrets(ctx);

  try {
    await removeOrphanMachines(ctx);
  } catch (error) {
    ctx.log(`could not delete orphan machines: ${formatErrorName(error)}`);
  }
}

async function runRecordRecovery(ctx: PreviewsContext, record: PreviewRecord): Promise<void> {
  if (findRepoConfig(ctx.config.repos, record.repo) === null) {
    await endPreview(ctx, record.id, 'repo-removed');

    return;
  }

  if (record.work === null) {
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
