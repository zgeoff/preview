import { findRepoConfig } from '../find-repo-config.ts';
import type { PreviewRecord, RepoConfig } from '../types.ts';

// Whether the config gives the repo other secrets than the ones the machine host last confirmed.
export function hasChangedSecrets(repos: readonly RepoConfig[], record: PreviewRecord): boolean {
  const secrets = findRepoConfig(repos, record.repo)?.secrets ?? [];

  return !isSameList(secrets, record.secrets);
}

function isSameList(left: readonly string[], right: readonly string[]): boolean {
  return left.toSorted().join('\n') === right.toSorted().join('\n');
}
