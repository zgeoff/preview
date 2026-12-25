import { expect, test } from 'bun:test';
import { makeAsync } from './make-async.ts';

test('it resolves with what the work returns', async () => {
  const double = makeAsync((value: number) => value * 2);

  await expect(double(4)).resolves.toBe(8);
});

test('it rejects when the work throws', async () => {
  const fail = makeAsync(() => {
    throw new Error('broke');
  });

  await expect(fail()).rejects.toThrow('broke');
});
