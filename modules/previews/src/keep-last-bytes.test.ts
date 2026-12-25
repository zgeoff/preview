import { expect, test } from 'bun:test';
import { keepLastBytes } from './keep-last-bytes.ts';

test.each([
  ['keeps a text that fits', 'abc', 3, 'abc'],
  ['keeps the end of a longer text', 'abcdef', 3, 'def'],
  ['drops a character that the limit would cut in two', 'aébc', 3, 'bc'],
])('it %s', (_label, text, limit, kept) => {
  expect(keepLastBytes(text, limit)).toBe(kept);
});
