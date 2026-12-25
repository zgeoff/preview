import type { CodeHost, CommitQuery, PullRequest } from '../types.ts';
import { makeAsync } from './make-async.ts';

interface FakeCommit {
  readonly repo: string;

  // A branch, or a tag written `refs/tags/<name>`.
  readonly ref: string;
  readonly files: Readonly<Record<string, string>>;
}

interface FakeComment {
  readonly repo: string;
  readonly pullRequest: number;
  readonly body: string;
}

export interface FakeCodeHost extends CodeHost {
  // Adds a commit to a ref and returns its SHA.
  readonly addCommit: (commit: FakeCommit) => string;
  readonly openPullRequest: (repo: string, pullRequest: PullRequest) => void;
  readonly closePullRequest: (repo: string, number: number) => void;

  // Leaves a pull request out of the next lists while it stays open, as a changing list can.
  readonly setUnlisted: (number: number) => void;
  readonly setFailing: (isFailing: boolean) => void;
  readonly setCommentFailing: (isFailing: boolean) => void;

  // The next `readFile` answers once the returned function is called.
  readonly holdNextRead: () => () => void;

  // The next `readFile` throws.
  readonly failNextRead: () => void;
  readonly comments: FakeComment[];
  readonly filesRead: string[];
}

export function createFakeCodeHost(): FakeCodeHost {
  const files = new Map<string, Readonly<Record<string, string>>>();
  const histories = new Map<string, string[]>();
  const pullRequests = new Map<string, Map<number, PullRequest>>();
  const unlisted = new Set<number>();

  const comments: FakeComment[] = [];
  const filesRead: string[] = [];
  let count = 0;
  let isFailing = false;
  let isCommentFailing = false;
  let isNextReadFailing = false;
  let heldRead: Promise<void> | null = null;

  const answer = <T>(value: T): T => {
    if (isFailing) {
      throw new Error('the code host did not answer');
    }

    return value;
  };

  const findHistory = (repo: string, ref: string) =>
    histories.get(`${repo} ${ref}`) ?? histories.get(`${repo} refs/tags/${ref}`);

  return {
    comments,
    filesRead,
    addCommit: (commit) => {
      count += 1;

      // differs in its first 7 characters, which a comment shows
      const sha = count.toString(16).padStart(7, '0').padEnd(40, 'a');
      const key = `${commit.repo} ${commit.ref}`;

      files.set(sha, commit.files);
      histories.set(key, [...(histories.get(key) ?? []), sha]);

      return sha;
    },
    openPullRequest: (repo, pullRequest) => {
      const open = pullRequests.get(repo) ?? new Map<number, PullRequest>();

      open.set(pullRequest.number, pullRequest);
      pullRequests.set(repo, open);
    },
    closePullRequest: (repo, number) => {
      pullRequests.get(repo)?.delete(number);
    },
    setUnlisted: (number) => {
      unlisted.add(number);
    },
    setFailing: (failing) => {
      isFailing = failing;
    },
    setCommentFailing: (failing) => {
      isCommentFailing = failing;
    },
    listRepos: makeAsync(() => {
      const repos = [...histories.keys()].map((key) => key.slice(0, key.indexOf(' ')));

      return answer([...new Set(repos)]);
    }),
    listPullRequests: makeAsync((repo) => {
      const open = [...(pullRequests.get(repo)?.values() ?? [])];

      return answer(open.filter((pullRequest) => !unlisted.has(pullRequest.number)));
    }),
    isPullRequestOpen: makeAsync((input) =>
      answer(pullRequests.get(input.repo)?.has(input.number) === true),
    ),
    resolveCommit: makeAsync((input: CommitQuery) => {
      const history = answer(findHistory(input.repo, input.ref));
      const newest = history?.at(-1);

      if (history === undefined || newest === undefined) {
        return { kind: 'ref-not-found' as const };
      }

      if (input.commit === undefined) {
        return { kind: 'found' as const, commit: newest };
      }

      return history.includes(input.commit)
        ? { kind: 'found' as const, commit: input.commit }
        : { kind: 'commit-not-in-ref' as const };
    }),
    holdNextRead: () => {
      const release = Promise.withResolvers<void>();

      heldRead = release.promise;

      return () => {
        release.resolve();
      };
    },
    failNextRead: () => {
      isNextReadFailing = true;
    },
    readFile: async (input) => {
      filesRead.push(`${input.commit} ${input.path}`);

      if (isNextReadFailing) {
        isNextReadFailing = false;
        throw new Error('the code host connection dropped');
      }

      const held = heldRead;

      heldRead = null;

      await held;

      return answer(files.get(input.commit)?.[input.path] ?? null);
    },
    readSource: makeAsync((input) => {
      const source = answer(`source of ${input.commit}`);
      const gzipped = Bun.gzipSync(new TextEncoder().encode(source));

      return new Response(gzipped).body ?? new ReadableStream();
    }),
    writeComment: makeAsync((input) => {
      if (isCommentFailing) {
        throw new Error('the code host refused the comment');
      }

      comments.push(answer(input));
    }),
  };
}
