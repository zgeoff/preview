import { expect, test } from 'bun:test';
import { findRepoName } from './find-repo-config.ts';

test.each([
  ['the exact entry over the wildcard', 'acme/kiln', 'Acme/Kiln'],
  ["the wildcard's owner with the repo's own name", 'ACME/Urn', 'acme/Urn'],
  ['nothing for a repo the config does not allow', 'globex/reactor', null],
])('it names %s', (_title, repo, expected) => {
  const name = findRepoName([{ name: 'acme/*' }, { name: 'Acme/Kiln' }], repo);

  expect(name).toBe(expected);
});
