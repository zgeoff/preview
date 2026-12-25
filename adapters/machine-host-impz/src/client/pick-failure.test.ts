import { expect, test } from 'bun:test';
import { ORPCError } from '@impz/client';
import { pickFailure } from './pick-failure.ts';

test.each([
  ['RAM_BUDGET_EXCEEDED', { kind: 'no-room', of: 'memory' }],
  ['DISK_FULL', { kind: 'no-room', of: 'disk' }],
  ['SERVICE_UNAVAILABLE', { kind: 'no-answer', message: 'SERVICE_UNAVAILABLE: kiln' }],
  ['BAD_GATEWAY', { kind: 'no-answer', message: 'BAD_GATEWAY: kiln' }],
  ['FORBIDDEN', { kind: 'refused', code: 'FORBIDDEN', message: 'kiln' }],
] as const)('it reads the code %s', (code, failure) => {
  const picked = pickFailure(new ORPCError(code, { message: 'kiln' }));

  expect(picked).toStrictEqual(failure);
});

test('it reads an error that is not from impz as no answer', () => {
  const picked = pickFailure(new TypeError('the socket closed'));

  expect(picked).toStrictEqual({ kind: 'no-answer', message: 'the socket closed' });
});
