import { createPrivateKey } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import type { CodeHost, RepoConfig } from '@stickybeak/previews';
import { readOptionalText, toSettledResult } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';
import { createCheckedArchive } from './archive/create-checked-archive.ts';
import { createAppTokens } from './auth/create-app-tokens.ts';
import { runWithRepoToken, sendToRepo } from './auth/send-to-repo.ts';
import type { RepoAccess } from './auth/send-to-repo.ts';
import { createGitHubClient } from './client/create-github-client.ts';
import { createCommentWriter } from './pulls/create-comment-writer.ts';
import { createPullRequestProbe } from './pulls/create-pull-request-probe.ts';
import { listPullRequests } from './pulls/list-pull-requests.ts';
import { listRepos } from './repos/list-repos.ts';
import { resolveCommit } from './repos/resolve-commit.ts';
import type { Fetch } from './types.ts';

export interface GitHubCodeHostOptions {
  readonly appClientID: string;
  readonly appKeyFile: string;

  // The repos that the config allows.
  readonly repos: readonly RepoConfig[];
  readonly fetch: Fetch;
  readonly clock: Clock;
}

export type CreatedGitHubCodeHost =
  | { kind: 'ok'; codeHost: CodeHost }
  | { kind: 'no-key-file' }
  | { kind: 'unreadable-key-file' }
  | { kind: 'not-a-key' };

// The code host on GitHub, signed in as the operator's App.
export async function createGitHubCodeHost(
  options: GitHubCodeHostOptions,
): Promise<CreatedGitHubCodeHost> {
  const file = await toSettledResult(readOptionalText(options.appKeyFile));

  if (file.status === 'rejected') {
    return { kind: 'unreadable-key-file' };
  }

  const text = file.value;

  if (text === undefined) {
    return { kind: 'no-key-file' };
  }

  const privateKey = parsePrivateKey(text);

  if (privateKey === null) {
    return { kind: 'not-a-key' };
  }

  const client = createGitHubClient({ fetch: options.fetch, clock: options.clock });

  const tokens = createAppTokens({
    client,
    clock: options.clock,
    appClientID: options.appClientID,
    privateKey,
  });

  const codeHost = createCodeHost({ client, tokens }, options.repos);

  return { kind: 'ok', codeHost };
}

function parsePrivateKey(text: string): KeyObject | null {
  try {
    const key = createPrivateKey(text);

    return key.asymmetricKeyType === 'rsa' ? key : null;
  } catch {
    return null;
  }
}

function createCodeHost(access: RepoAccess, repos: readonly RepoConfig[]): CodeHost {
  return {
    listRepos: () => listRepos(access, repos),
    listPullRequests: (repo) => listPullRequests(access, repo),
    isPullRequestOpen: createPullRequestProbe(access),
    resolveCommit: (input) => resolveCommit(access, input),
    readFile: async (input) => {
      const path = input.path.split('/').map((segment) => encodeURIComponent(segment));
      const commit = encodeURIComponent(input.commit);

      const answer = await sendToRepo(access, input.repo, {
        method: 'GET',
        path: `/repos/${input.repo}/contents/${path.join('/')}?ref=${commit}`,
        accept: 'application/vnd.github.raw+json',
        allow: [404],
      });

      if (answer.status !== 404) {
        return answer.text;
      }

      // GitHub answers 404 for a repo the App lost too, so only a commit that still reads says that
      // the file is missing
      await sendToRepo(access, input.repo, {
        method: 'GET',
        path: `/repos/${input.repo}/git/commits/${commit}`,
      });

      return null;
    },
    readSource: async (input) => {
      const commit = encodeURIComponent(input.commit);

      const source = await runWithRepoToken(access, input.repo, (token) =>
        access.client.readArchive(`/repos/${input.repo}/tarball/${commit}`, token),
      );

      return createCheckedArchive(source);
    },
    writeComment: createCommentWriter(access),
  };
}
