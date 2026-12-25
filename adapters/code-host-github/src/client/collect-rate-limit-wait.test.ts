import { expect, test } from 'bun:test';
import { collectRateLimitWait } from './collect-rate-limit-wait.ts';

test.each([
  ['a retry-after', 429, [['retry-after', '7']], { kind: 'limited', waitMs: 7000 }],
  [
    'a spent limit with its reset',
    403,
    [
      ['x-ratelimit-remaining', '0'],
      ['x-ratelimit-reset', '30'],
    ],
    { kind: 'limited', waitMs: 20_000 },
  ],
  ['a refusal of access', 403, [['x-ratelimit-remaining', '12']], { kind: 'none' }],
  ['another status', 500, [['retry-after', '7']], { kind: 'none' }],
] as const)('it reads %s', (_title, status, entries, expected) => {
  const headers = new Headers(entries.map(([name, value]) => [name, value]));

  const answer = { status, headers, text: 'Forbidden' };
  const limit = collectRateLimitWait(answer, 10_000);

  expect(limit).toStrictEqual(expected);
});

test('it reads a secondary limit from the body, which names no time', () => {
  const answer = { status: 403, headers: new Headers(), text: 'a secondary rate limit' };
  const limit = collectRateLimitWait(answer, 10_000);

  expect(limit).toStrictEqual({ kind: 'limited', waitMs: null });
});
