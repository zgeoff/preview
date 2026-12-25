import { expect, test } from 'bun:test';
import { parseRepoName } from './parse-repo-name.ts';

test.each([
  ['acme/greenhouse.js', { owner: 'acme', name: 'greenhouse.js' }],
  ['acme/..', null],
  ['acme/a/b', null],
  ['acme/a?b', null],
  ['acme', null],
])('it reads the repo %s', (repo, expected) => {
  expect(parseRepoName(repo)).toStrictEqual(expected);
});
