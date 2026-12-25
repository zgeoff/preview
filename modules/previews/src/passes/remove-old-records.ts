import { recordKeepMs } from '../constants.ts';
import type { PreviewsContext } from '../core/create-context.ts';
import { findRepoConfig } from '../find-repo-config.ts';

// Deletes the record of a preview that ended 30 days ago, once its pull request is closed. A repo
// that the config dropped is read no more, so its records don't wait for that.
export async function removeOldRecords(ctx: PreviewsContext): Promise<void> {
  const records = await ctx.store.list({ includeEnded: true });

  const cutoffMs = ctx.clock.now() - recordKeepMs;

  for (const record of records) {
    const isWaiting =
      record.source.kind === 'pull-request' &&
      !record.isPullRequestClosed &&
      findRepoConfig(ctx.config.repos, record.repo) !== null;

    if (record.end !== null && record.end.atMs <= cutoffMs && !isWaiting) {
      await ctx.store.remove(record.id);
    }
  }
}
