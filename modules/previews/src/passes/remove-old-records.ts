import { recordKeepMs } from '../constants.ts';
import type { PreviewsContext } from '../core/create-context.ts';
import { findRepoConfig } from '../find-repo-config.ts';
import { formatErrorName } from '../format-error-name.ts';
import type { PreviewRecord } from '../types.ts';

// Deletes the record of a preview that ended 30 days ago, once its pull request is closed.
export async function removeOldRecords(ctx: PreviewsContext): Promise<void> {
  const records = await ctx.store.list({ includeEnded: true });

  const cutoffMs = ctx.clock.now() - recordKeepMs;

  for (const record of records) {
    if (record.end === null || record.end.atMs > cutoffMs) {
      continue;
    }

    if (!(await probeOpenPullRequest(ctx, record))) {
      await ctx.store.remove(record.id);
    }
  }
}

// The sync reads no repo that the config dropped, so a pull request there can close or reopen unseen,
// and the code host is asked about it every time. No answer counts as open.
async function probeOpenPullRequest(ctx: PreviewsContext, record: PreviewRecord): Promise<boolean> {
  if (record.source.kind !== 'pull-request') {
    return false;
  }

  if (findRepoConfig(ctx.config.repos, record.repo) !== null) {
    return !record.isPullRequestClosed;
  }

  try {
    return await ctx.codeHost.isPullRequestOpen({
      repo: record.repo,
      number: record.source.number,
    });
  } catch (error) {
    ctx.log(`could not read the pull request of ${record.id}: ${formatErrorName(error)}`);

    return true;
  }
}
