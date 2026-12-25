import { expect, test } from 'bun:test';
import { isNoSpace } from './is-no-space.ts';

test.each([
  ['write /var/lib/docker/tmp: No space left on device', true],
  ['port is already allocated', false],
])('it reads %j as %p', (text, expected) => {
  expect(isNoSpace(text)).toBe(expected);
});
