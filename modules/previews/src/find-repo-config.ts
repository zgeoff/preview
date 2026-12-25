import type { RepoConfig } from './types.ts';

// The config of a repo: its exact name wins over its owner's `*`.
export function findRepoConfig(repos: readonly RepoConfig[], repo: string): RepoConfig | null {
  const owner = repo.slice(0, repo.indexOf('/'));

  return (
    repos.find((entry) => entry.name === repo) ??
    repos.find((entry) => entry.name === `${owner}/*`) ??
    null
  );
}
