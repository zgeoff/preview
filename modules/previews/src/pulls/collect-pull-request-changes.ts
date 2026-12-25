import type { PreviewRecord, PullRequest } from '../types.ts';

export interface RepoFacts {
  readonly pullRequests: readonly PullRequest[];

  // Every record of the repo's pull requests, ended ones included.
  readonly records: readonly PreviewRecord[];

  // Whether the head commit of an open pull request has a Compose file, for each head that
  // `collectHeadsToRead` named.
  readonly hasComposeFile: ReadonlyMap<string, boolean>;

  // The pull requests that are missing from the list and that the code host says are closed.
  readonly closed: ReadonlySet<number>;
}

export type PullRequestChange =
  | { kind: 'create'; number: number; commit: string }
  | { kind: 'move'; id: string; commit: string }
  | { kind: 'end'; id: string; reason: 'closed' | 'file-removed' }
  | { kind: 'mark-closed'; id: string };

// What brings a repo's previews into line with its open pull requests.
export function collectPullRequestChanges(facts: RepoFacts): PullRequestChange[] {
  const forOpen = facts.pullRequests.flatMap((pullRequest) =>
    collectOpenChanges(pullRequest, facts),
  );

  const forClosed = facts.records.flatMap((record): PullRequestChange[] => {
    const number = record.source.kind === 'pull-request' ? record.source.number : null;

    if (number === null || !facts.closed.has(number) || record.isPullRequestClosed) {
      return [];
    }

    const marked: PullRequestChange = { kind: 'mark-closed', id: record.id };

    return record.end === null
      ? [{ kind: 'end', id: record.id, reason: 'closed' }, marked]
      : [marked];
  });

  return [...forOpen, ...forClosed];
}

// The open pull requests whose head commit the rules must read: a head that no live preview has,
// and that no caller ended a preview of.
export function collectHeadsToRead(
  pullRequests: readonly PullRequest[],
  records: readonly PreviewRecord[],
): PullRequest[] {
  return pullRequests.filter((pullRequest) => {
    const own = collectOwnRecords(records, pullRequest.number);
    const live = own.find((record) => record.end === null);

    return live === undefined
      ? !isEndedByCaller(own, pullRequest.headCommit)
      : live.commit !== pullRequest.headCommit;
  });
}

function collectOpenChanges(pullRequest: PullRequest, facts: RepoFacts): PullRequestChange[] {
  const hasFile = facts.hasComposeFile.get(pullRequest.headCommit);

  if (hasFile === undefined) {
    return [];
  }

  const own = collectOwnRecords(facts.records, pullRequest.number);
  const live = own.find((record) => record.end === null);

  if (live === undefined) {
    // another pull request at the same head can have had it read
    return hasFile && !isEndedByCaller(own, pullRequest.headCommit)
      ? [{ kind: 'create', number: pullRequest.number, commit: pullRequest.headCommit }]
      : [];
  }

  return hasFile
    ? [{ kind: 'move', id: live.id, commit: pullRequest.headCommit }]
    : [{ kind: 'end', id: live.id, reason: 'file-removed' }];
}

function collectOwnRecords(records: readonly PreviewRecord[], number: number): PreviewRecord[] {
  return records.filter(
    (record) => record.source.kind === 'pull-request' && record.source.number === number,
  );
}

// Whether a caller ended a preview of this head since the pull request last opened.
function isEndedByCaller(records: readonly PreviewRecord[], headCommit: string): boolean {
  return records.some(
    (record) =>
      record.end?.reason === 'caller' &&
      record.commit === headCommit &&
      !record.isPullRequestClosed,
  );
}
