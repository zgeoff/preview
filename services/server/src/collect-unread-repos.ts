import type { Preview } from '@stickybeak/contract';

export type ListedPreview = Pick<Preview, 'previewID' | 'repo' | 'source'>;

export interface UnreadRepo {
  readonly repo: string;
  readonly previewIDs: readonly string[];
}

// The repos that hold a pull request's preview and are missing from the list of repos to read, so
// nothing tells when their pull requests close.
export function collectUnreadRepos(
  previews: readonly ListedPreview[],
  repos: readonly string[],
): UnreadRepo[] {
  const listed = new Set(repos.map((repo) => repo.toLowerCase()));

  const missed = previews.filter(
    (preview) => preview.source.kind === 'pull-request' && !listed.has(preview.repo.toLowerCase()),
  );

  return [...Map.groupBy(missed, (preview) => preview.repo)].map(([repo, held]) => ({
    repo,
    previewIDs: held.map((preview) => preview.previewID),
  }));
}
