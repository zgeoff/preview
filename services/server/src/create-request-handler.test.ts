import { expect, test } from 'bun:test';
import { startTestServer } from './test-utils/start-test-server.ts';

test.each<[string, Record<string, string>]>([
  ['no token', {}],
  ['a wrong token', { authorization: 'Bearer wrong' }],
])('it refuses an API call with %s', async (_label, headers) => {
  const server = await startTestServer();
  const response = await fetch(`${server.url}/rpc/previews/list`, { method: 'POST', headers });
  const body = await response.json();

  expect({ status: response.status, body }).toMatchObject({
    status: 401,
    body: { json: { code: 'UNAUTHORIZED' } },
  });
});

test('it answers health with 200 when the machine host answers, without a token', async () => {
  const server = await startTestServer();
  const response = await fetch(`${server.url}/health`);

  expect(response.status).toBe(200);
});

test('it answers 404 on an unknown path', async () => {
  const server = await startTestServer();
  const response = await fetch(`${server.url}/admin`);

  expect(response.status).toBe(404);
});
