import { expect, test } from 'bun:test';
import { toSettledResult } from '@zgeoff/std';
import { makeAsync } from './make-async.ts';

test('it resolves with what the work returns', async () => {
  const double = makeAsync((value: number) => value * 2);

  const doubled = await double(4);

  expect(doubled).toBe(8);
});

test('it rejects when the work throws', async () => {
  const fail = makeAsync(() => {
    throw new Error('broke');
  });

  const settled = await toSettledResult(fail());

  expect(settled).toMatchObject({ status: 'rejected', reason: { message: 'broke' } });
});
