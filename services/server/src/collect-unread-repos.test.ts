import { expect, test } from 'bun:test';
import { collectUnreadRepos } from './collect-unread-repos.ts';

test.each([
  [
    'a repo that is no longer listed',
    [{ previewID: 'pv_a', repo: 'acme/urn', source: { kind: 'pull-request', number: 4 } as const }],
  ],
])('it collects %s', (_title, previews) => {
  const unread = collectUnreadRepos(previews, ['acme/kiln']);

  expect(unread).toStrictEqual([{ repo: 'acme/urn', previewIDs: ['pv_a'] }]);
});

test.each([
  [
    'a listed repo in another case',
    { previewID: 'pv_a', repo: 'Acme/Kiln', source: { kind: 'pull-request', number: 4 } as const },
  ],
  [
    'a preview of a ref, which no pull request ends',
    { previewID: 'pv_a', repo: 'acme/urn', source: { kind: 'ref', ref: 'main' } as const },
  ],
])('it leaves out %s', (_title, preview) => {
  const unread = collectUnreadRepos([preview], ['acme/kiln']);

  expect(unread).toStrictEqual([]);
});

test('it collects the previews of one repo together', () => {
  const unread = collectUnreadRepos(
    [
      { previewID: 'pv_a', repo: 'acme/urn', source: { kind: 'pull-request', number: 4 } as const },
      { previewID: 'pv_b', repo: 'acme/urn', source: { kind: 'pull-request', number: 4 } as const },
    ],
    [],
  );

  expect(unread).toStrictEqual([{ repo: 'acme/urn', previewIDs: ['pv_a', 'pv_b'] }]);
});
