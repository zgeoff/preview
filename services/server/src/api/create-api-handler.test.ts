import { expect, test } from 'bun:test';
import { createReadyPreview } from '../test-utils/create-ready-preview.ts';
import { startTestServer } from '../test-utils/start-test-server.ts';

// the client's error carries no status, so these read it off the wire
test.each<[string, number, string, Record<string, unknown>]>([
  ['preview-not-found', 404, 'get', { previewID: 'pv_none00' }],
  ['repo-not-allowed', 403, 'create', { repo: 'acme/shed', ref: 'main' }],
  ['ref-not-found', 404, 'create', { repo: 'acme/greenhouse', ref: 'nowhere' }],
  [
    'commit-not-in-ref',
    422,
    'create',
    { repo: 'acme/greenhouse', ref: 'main', commit: 'b'.repeat(40) },
  ],
  ['expiry-over-cap', 422, 'create', { repo: 'acme/greenhouse', ref: 'main', expiresIn: '8d' }],
])('it sends %s with status %d', async (code, status, procedure, input) => {
  const server = await startTestServer();

  const response = await fetch(`${server.url}/rpc/previews/${procedure}`, {
    method: 'POST',
    headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
    body: JSON.stringify({ json: input }),
  });

  const body = await response.json();

  expect({ status: response.status, body }).toMatchObject({ status, body: { json: { code } } });
});

test('it sends machine-no-room with status 503', async () => {
  const server = await startTestServer();
  const previewID = await createReadyPreview(server);
  const [machine] = await server.machines.list();

  await server.machines.sleep(machine?.name ?? '');

  server.machines.setMaxAwake(0);

  const response = await fetch(`${server.url}/rpc/previews/open`, {
    method: 'POST',
    headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
    body: JSON.stringify({ json: { previewID } }),
  });

  expect(response.status).toBe(503);
});
