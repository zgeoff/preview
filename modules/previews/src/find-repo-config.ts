import type { RepoConfig } from './types.ts';

// The config of a repo: its exact name wins over its owner's `*`. GitHub reads a name in any case,
// so this does too.
export function findRepoConfig(repos: readonly RepoConfig[], repo: string): RepoConfig | null {
  const name = repo.toLowerCase();
  const owner = name.slice(0, name.indexOf('/'));

  return (
    repos.find((entry) => entry.name.toLowerCase() === name) ??
    repos.find((entry) => entry.name.toLowerCase() === `${owner}/*`) ??
    null
  );
}

// The one spelling of a repo that its previews are kept under: the exact entry's, or else the
// wildcard's owner with the repo's own name. Null for a repo that the config does not allow.
export function findRepoName(repos: readonly RepoConfig[], repo: string): string | null {
  const config = findRepoConfig(repos, repo);

  if (config === null) {
    return null;
  }

  return config.name.endsWith('/*')
    ? `${config.name.slice(0, -1)}${repo.slice(repo.indexOf('/') + 1)}`
    : config.name;
}
