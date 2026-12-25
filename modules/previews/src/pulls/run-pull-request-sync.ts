import { match } from 'ts-pattern';
import { buildMachineName } from '../build-machine-name.ts';
import { composeFilePath } from '../constants.ts';
import type { PreviewsContext } from '../core/create-context.ts';
import { findRepoConfig } from '../find-repo-config.ts';
import { formatErrorName } from '../format-error-name.ts';
import { endPreview } from '../preview/end-preview.ts';
import type { PreviewRecord, PullRequest } from '../types.ts';
import { collectHeadsToRead, collectPullRequestChanges } from './collect-pull-request-changes.ts';
import type { PullRequestChange, RepoFacts } from './collect-pull-request-changes.ts';
import { formatComment } from './format-comment.ts';

// Reads one repo's pull requests and brings its previews and their comments into line. It reads
// everything before it changes anything, so a failed read changes nothing.
export async function runPullRequestSync(ctx: PreviewsContext, repo: string): Promise<void> {
  if (findRepoConfig(ctx.config.repos, repo) === null) {
    return;
  }

  const facts = await readRepoFacts(ctx, repo);

  if (facts === null) {
    return;
  }

  for (const change of collectPullRequestChanges(facts)) {
    await writeChange(ctx, repo, change);
  }

  await writeComments(ctx, repo);
}

async function readRepoFacts(ctx: PreviewsContext, repo: string): Promise<RepoFacts | null> {
  const records = await readPullRequestRecords(ctx, repo);

  try {
    const pullRequests = await ctx.codeHost.listPullRequests(repo);
    const hasComposeFile = await readComposeFiles(ctx, repo, pullRequests, records);
    const closed = await readClosed(ctx, repo, pullRequests, records);

    return { pullRequests, records, hasComposeFile, closed };
  } catch (error) {
    ctx.log(`could not read the pull requests of ${repo}: ${formatErrorName(error)}`);

    return null;
  }
}

async function readPullRequestRecords(
  ctx: PreviewsContext,
  repo: string,
): Promise<PreviewRecord[]> {
  const records = await ctx.store.list({ repo, includeEnded: true });

  return records.filter((record) => record.source.kind === 'pull-request');
}

async function readComposeFiles(
  ctx: PreviewsContext,
  repo: string,
  pullRequests: readonly PullRequest[],
  records: readonly PreviewRecord[],
): Promise<Map<string, boolean>> {
  const found = new Map<string, boolean>();

  for (const pullRequest of collectHeadsToRead(pullRequests, records)) {
    const commit = pullRequest.headCommit;
    const key = `${repo}@${commit}`;
    const known = ctx.composeFiles.get(key);
    const read = known === undefined ? await probeComposeFile(ctx, repo, commit) : null;
    const hasFile = known ?? read === true;

    ctx.composeFiles.set(key, hasFile);
    found.set(commit, hasFile);
  }

  return found;
}

async function probeComposeFile(
  ctx: PreviewsContext,
  repo: string,
  commit: string,
): Promise<boolean> {
  const file = await ctx.codeHost.readFile({ repo, commit, path: composeFilePath });

  return file !== null;
}

// The pull requests of the records that are missing from the list and really closed. The list can
// change while it is read, so each one is asked about on its own.
async function readClosed(
  ctx: PreviewsContext,
  repo: string,
  pullRequests: readonly PullRequest[],
  records: readonly PreviewRecord[],
): Promise<Set<number>> {
  const listed = new Set(pullRequests.map((pullRequest) => pullRequest.number));

  const missing = new Set(
    records.flatMap((record) =>
      record.source.kind === 'pull-request' &&
      !record.isPullRequestClosed &&
      !listed.has(record.source.number)
        ? [record.source.number]
        : [],
    ),
  );

  const closed = new Set<number>();

  for (const number of missing) {
    const isOpen = await ctx.codeHost.isPullRequestOpen({ repo, number });

    if (!isOpen) {
      closed.add(number);
    }
  }

  return closed;
}

async function writeChange(
  ctx: PreviewsContext,
  repo: string,
  change: PullRequestChange,
): Promise<void> {
  await match(change)
    .with({ kind: 'create' }, async (created) => {
      await writeWaitingPreview(ctx, repo, created.number, created.commit);
    })
    .with({ kind: 'move' }, async (moved) => {
      await ctx.store.update(moved.id, { commit: moved.commit });

      ctx.changes.notify(moved.id);
    })
    .with({ kind: 'end' }, async (ended) => {
      await endPreview(ctx, ended.id, ended.reason);
    })
    .with({ kind: 'mark-closed' }, async (closed) => {
      await ctx.store.updateEnded(closed.id, { isPullRequestClosed: true });
    })
    .exhaustive();
}

async function writeWaitingPreview(
  ctx: PreviewsContext,
  repo: string,
  number: number,
  commit: string,
): Promise<void> {
  const nowMs = ctx.clock.now();

  for (;;) {
    const id = `pv_${ctx.createID()}`;

    const isInserted = await ctx.store.insert({
      id,
      repo,
      source: { kind: 'pull-request', number },
      commit,
      deployedCommit: null,
      stackCommit: null,
      composeCommit: null,
      isBuilt: false,
      app: null,
      machineName: buildMachineName(repo, id),
      secrets: findRepoConfig(ctx.config.repos, repo)?.secrets ?? [],
      createdAtMs: nowMs,
      expiresAtMs: null,
      lastUsedAtMs: nowMs,
      work: null,
      failure: null,
      end: null,
      isPullRequestClosed: false,
      comment: null,
    });

    if (isInserted) {
      return;
    }
  }
}

// Writes each pull request's comment when its text changed. A failed write leaves the preview as it
// is, and the next read tries again.
async function writeComments(ctx: PreviewsContext, repo: string): Promise<void> {
  const records = await readPullRequestRecords(ctx, repo);

  const newest = new Map<number, PreviewRecord>();

  for (const record of records) {
    if (record.source.kind === 'pull-request' && !newest.has(record.source.number)) {
      newest.set(record.source.number, record);
    }
  }

  for (const [number, record] of newest) {
    const body = formatComment(record, ctx.config.publicURL);

    if (body !== record.comment) {
      await writeComment(ctx, record, number, body);
    }
  }
}

async function writeComment(
  ctx: PreviewsContext,
  record: PreviewRecord,
  number: number,
  body: string,
): Promise<void> {
  try {
    await ctx.codeHost.writeComment({ repo: record.repo, pullRequest: number, body });
  } catch (error) {
    ctx.log(`could not write the comment of ${record.repo}#${number}: ${formatErrorName(error)}`);

    return;
  }

  const write = record.end === null ? ctx.store.update : ctx.store.updateEnded;

  await write(record.id, { comment: body });
}
