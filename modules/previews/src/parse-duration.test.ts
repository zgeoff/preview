import { expect, test } from 'bun:test';
import { parseDuration } from './parse-duration.ts';

test.each([
  ['90m', 5_400_000],
  ['24h', 86_400_000],
  ['3d', 259_200_000],
  ['0m', null],
  ['1.5h', null],
  ['10s', null],
  ['h', null],
])('it reads %s', (text, expected) => {
  expect(parseDuration(text)).toBe(expected);
});
