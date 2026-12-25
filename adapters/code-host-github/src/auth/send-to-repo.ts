import type * as z from 'zod';
import type { GitHubAnswer, GitHubClient, GitHubRequest } from '../client/create-github-client.ts';
import { GitHubError } from '../client/github-error.ts';
import { parseRepoName } from '../repos/parse-repo-name.ts';
import type { AppTokens } from './create-app-tokens.ts';

export interface RepoAccess {
  readonly client: GitHubClient;
  readonly tokens: AppTokens;
}

// Sends a request with the repo's own token, and forgets a token that GitHub refuses.
export function sendToRepo(
  access: RepoAccess,
  repo: string,
  request: Omit<GitHubRequest, 'token'>,
): Promise<GitHubAnswer> {
  return runWithRepoToken(access, repo, (token) => access.client.send({ ...request, token }));
}

// Reads with the repo's own token. Null for a status that the request allows.
export function readFromRepo<T>(
  access: RepoAccess,
  repo: string,
  request: Omit<GitHubRequest, 'token'>,
  schema: z.ZodType<T>,
): Promise<T | null> {
  return runWithRepoToken(access, repo, (token) =>
    access.client.readOptional({ ...request, token }, schema),
  );
}

// Runs the work with the repo's own token.
export async function runWithRepoToken<T>(
  access: RepoAccess,
  repo: string,
  work: (token: string) => Promise<T>,
): Promise<T> {
  const name = parseRepoName(repo);
  const token = name === null ? null : await access.tokens.readRepoToken(name);

  if (token === null) {
    throw new GitHubError(`the App is not installed on ${repo}`, null);
  }

  try {
    return await work(token);
  } catch (error) {
    if (error instanceof GitHubError && error.status === 401) {
      access.tokens.removeToken(token);
    }

    throw error;
  }
}
