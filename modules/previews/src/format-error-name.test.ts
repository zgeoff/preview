import { expect, test } from 'bun:test';
import { formatErrorName } from './format-error-name.ts';

test.each([
  ['gives an error by its name', new TypeError('example output'), 'TypeError'],
  [
    'adds the code of an error that has one',
    Object.assign(new Error('example output'), { code: 'ECONNRESET' }),
    'Error (ECONNRESET)',
  ],
  ['gives no text of a thrown value', 'example output', 'an unknown error'],
])('it %s', (_label, error, formatted) => {
  expect(formatErrorName(error)).toBe(formatted);
});
