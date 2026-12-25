import { expect, test } from 'bun:test';
import { isPortTaken } from './is-port-taken.ts';

test.each([
  ['Bind for 127.0.0.1:21001 failed: port is already allocated', true],
  ['listen tcp4 127.0.0.1:21001: bind: address already in use', true],
  ['no space left on device', false],
])('it reads %j as %p', (text, expected) => {
  expect(isPortTaken(text)).toBe(expected);
});
