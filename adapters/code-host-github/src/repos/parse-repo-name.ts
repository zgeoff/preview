import type { RepoName } from '../types.ts';

const repoPattern = /^(?<owner>[\w.-]+)\/(?<name>[\w.-]+)$/u;

const dots = new Set(['.', '..']);

// The owner and the name of `owner/name`, or null for anything that could reach another path of
// the API.
export function parseRepoName(repo: string): RepoName | null {
  const groups = repoPattern.exec(repo)?.groups;
  const owner = groups?.['owner'];
  const name = groups?.['name'];

  if (owner === undefined || name === undefined || dots.has(owner) || dots.has(name)) {
    return null;
  }

  return { owner, name };
}
