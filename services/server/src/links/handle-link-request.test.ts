import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { createReadyPreview } from '../test-utils/create-ready-preview.ts';
import { startTestServer } from '../test-utils/start-test-server.ts';

test('it redirects the link of a ready preview to its app', async () => {
  const server = await startTestServer();
  const previewID = await createReadyPreview(server);
  const response = await fetch(`${server.url}/open/${previewID}`, { redirect: 'manual' });

  expect({ status: response.status, location: response.headers.get('location') }).toStrictEqual({
    status: 302,
    location: server.appURL,
  });
});

test('it shows a page that reloads while a preview builds', async () => {
  const server = await startTestServer();

  server.machines.setBehaviourOnce('up', { stdout: '<b>planting</b>\n', hangs: true });

  const created = await server.client.previews.create({ repo: 'acme/greenhouse', ref: 'main' });

  await waitFor(async () => {
    const lines = await server.previews.readLogs({
      previewID: created.previewID,
      source: { kind: 'build' },
    });

    const read = lines.kind === 'ok' ? await Array.fromAsync(lines.lines) : [];

    expect(read).toHaveLength(1);
  });

  const response = await fetch(`${server.url}/open/${created.previewID}`);
  const body = await response.text();

  expect({ status: response.status, body }).toStrictEqual({
    status: 202,
    body: expect.stringContaining('<meta http-equiv="refresh" content="3"><meta name="viewport"'),
  });
});

test('it shows HTML in a build log as text', async () => {
  const server = await startTestServer();

  server.machines.setBehaviourOnce('up', {
    stdout: '<script>alert("weeds")</script>\n',
    exitCode: 1,
  });

  const previewID = await createReadyPreview(server);
  const response = await fetch(`${server.url}/open/${previewID}`);
  const body = await response.text();

  expect({
    status: response.status,
    hasScript: body.includes('<script>'),
    hasText: body.includes('&lt;script&gt;alert(&quot;weeds&quot;)&lt;/script&gt;'),
    hasRetry: body.includes(`<form method="post" action="/open/${previewID}">`),
    policy: response.headers.get('content-security-policy'),
  }).toStrictEqual({
    status: 502,
    hasScript: false,
    hasText: true,
    hasRetry: true,
    policy: expect.stringContaining("default-src 'none'"),
  });
});

test('it answers 404 for a preview that does not exist', async () => {
  const server = await startTestServer();
  const response = await fetch(`${server.url}/open/pv_none00`);

  expect(response.status).toBe(404);
});

test('it answers 410 for an ended preview', async () => {
  const server = await startTestServer();
  const previewID = await createReadyPreview(server);

  await server.client.previews.end({ previewID });

  const response = await fetch(`${server.url}/open/${previewID}`);

  expect(response.status).toBe(410);
});

test('it answers 502 when the host has no room to wake the preview', async () => {
  const server = await startTestServer();
  const previewID = await createReadyPreview(server);
  const [machine] = await server.machines.list();

  await server.machines.sleep(machine?.name ?? '');

  server.machines.setMaxAwake(0);

  const response = await fetch(`${server.url}/open/${previewID}`);

  expect(response.status).toBe(502);
});

test.each<[string, Record<string, string>]>([
  ['an image', { 'sec-fetch-dest': 'image', 'sec-fetch-mode': 'no-cors' }],
  ['a frame', { 'sec-fetch-dest': 'iframe', 'sec-fetch-mode': 'navigate' }],
  ['a prefetch', { 'sec-purpose': 'prefetch' }],
])('it refuses to open the link as %s', async (_label, headers) => {
  const server = await startTestServer();
  const previewID = await createReadyPreview(server);
  const response = await fetch(`${server.url}/open/${previewID}`, { headers });

  expect(response.status).toBe(403);
});

test('it retries a failed preview from its own page', async () => {
  const server = await startTestServer();

  server.machines.setBehaviourOnce('up', { exitCode: 1 });

  const previewID = await createReadyPreview(server);

  const response = await fetch(`${server.url}/open/${previewID}`, {
    method: 'POST',
    headers: { 'sec-fetch-site': 'same-origin' },
    redirect: 'manual',
  });

  expect({ status: response.status, location: response.headers.get('location') }).toStrictEqual({
    status: 303,
    location: `/open/${previewID}`,
  });
});

test('it refuses a retry from another site', async () => {
  const server = await startTestServer();
  const previewID = await createReadyPreview(server);

  const response = await fetch(`${server.url}/open/${previewID}`, {
    method: 'POST',
    headers: { 'sec-fetch-site': 'cross-site' },
  });

  expect(response.status).toBe(403);
});

test('it refuses another method on a link', async () => {
  const server = await startTestServer();
  const response = await fetch(`${server.url}/open/pv_none00`, { method: 'DELETE' });

  expect(response.status).toBe(405);
});

test('it refuses a retry from a frame', async () => {
  const server = await startTestServer();
  const previewID = await createReadyPreview(server);

  const response = await fetch(`${server.url}/open/${previewID}`, {
    method: 'POST',
    headers: {
      'sec-fetch-site': 'same-origin',
      'sec-fetch-dest': 'iframe',
      'sec-fetch-mode': 'navigate',
    },
    redirect: 'manual',
  });

  expect(response.status).toBe(403);
});
