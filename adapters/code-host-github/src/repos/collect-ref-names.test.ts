import { expect, test } from 'bun:test';
import { collectRefNames } from './collect-ref-names.ts';

test.each([
  ['main', ['refs/heads/main', 'refs/tags/main']],
  ['feature/kiln', ['refs/heads/feature/kiln', 'refs/tags/feature/kiln']],
  ['refs/heads/main', ['refs/heads/main']],
  ['refs/tags/v1', ['refs/tags/v1']],
  ['refs/release', ['refs/heads/refs/release', 'refs/tags/refs/release']],
  ['refs/pull/1/head', ['refs/heads/refs/pull/1/head', 'refs/tags/refs/pull/1/head']],
  ['a'.repeat(40), []],
  ['main/../x', []],
  ['', []],
])('it reads the ref %p', (ref, expected) => {
  expect(collectRefNames(ref)).toStrictEqual(expected);
});
