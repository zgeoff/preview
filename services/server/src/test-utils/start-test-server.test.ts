import { expect, test } from 'bun:test';
import { startTestServer } from './start-test-server.ts';

test('it starts a server whose client reaches it', async () => {
  const server = await startTestServer();
  const listed = await server.client.previews.list();

  expect(listed).toStrictEqual([]);
});
