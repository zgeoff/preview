import { expect, test } from 'bun:test';
import { readFreePort } from './read-free-port.ts';

test('it finds a port that nothing listens on, outside the taken ones', async () => {
  const port = await readFreePort(new Set([21_001]));

  const listener = Bun.serve({ port, hostname: '127.0.0.1', fetch: () => new Response('ok') });

  await listener.stop(true);

  expect({ port: listener.port, isTaken: port === 21_001 }).toStrictEqual({
    port,
    isTaken: false,
  });
});
