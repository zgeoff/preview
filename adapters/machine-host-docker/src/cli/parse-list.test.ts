import { expect, test } from 'bun:test';
import { parseList } from './parse-list.ts';

test.each(['', '\n', '[]'])('it reads no entry from %j', (text) => {
  expect(parseList(text)).toStrictEqual([]);
});
