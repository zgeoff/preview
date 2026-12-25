import { expect, test } from 'bun:test';
import { toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { createReadyPreview } from '../test-utils/create-ready-preview.ts';
import { startTestServer } from '../test-utils/start-test-server.ts';

test('it creates a preview and reads it through the API', async () => {
  const server = await startTestServer();
  const previewID = await createReadyPreview(server);
  const read = await server.client.previews.get({ previewID });

  expect(read).toStrictEqual({
    previewID,
    repo: 'acme/greenhouse',
    source: { kind: 'ref', ref: 'main' },
    status: 'ready',
    commit: expect.any(String),
    deployedCommit: read.commit,
    linkURL: `http://127.0.0.1:8417/open/${previewID}`,
    url: server.appURL,
    failure: null,
    createdAt: '2026-01-05T09:00:00.000Z',
    expiresAt: '2026-01-06T09:00:00.000Z',
  });
});

test('it runs a command in a service', async () => {
  const server = await startTestServer();
  const previewID = await createReadyPreview(server);

  const result = await server.client.previews.run({
    previewID,
    service: 'web',
    argv: ['echo', 'hello'],
  });

  expect(result).toStrictEqual({
    exitCode: 0,
    stdout: 'hello\n',
    stderr: '',
    isTruncated: false,
  });
});

test('it stops a command whose caller goes away', async () => {
  const server = await startTestServer();
  const previewID = await createReadyPreview(server);

  const caller = new AbortController();

  server.machines.setBehaviour((run) => (run.argv.includes('exec') ? { hangs: true } : undefined));

  const running = server.client.previews.run(
    { previewID, service: 'web', argv: ['sleep', '600'] },
    { signal: caller.signal },
  );

  await waitFor(() => {
    expect(server.machines.runs.at(-1)?.argv).toContain('sleep');
  });

  caller.abort();

  await toSettledResult(running);

  await waitFor(() => {
    expect(server.machines.stopped).toHaveLength(1);
  });
});

test('it streams the build log', async () => {
  const server = await startTestServer();

  server.machines.setBehaviourOnce('up', { stdout: 'built\n' });

  const previewID = await createReadyPreview(server);
  const logs = await server.client.previews.logs({ previewID, source: { kind: 'build' } });
  const lines = await Array.fromAsync(logs);

  expect(lines).toStrictEqual([{ at: '2026-01-05T09:00:00.000Z', text: 'built' }]);
});

test.each<[string, Record<string, string>, object]>([
  ['repo-not-allowed', { repo: 'acme/shed', ref: 'main' }, { data: { repo: 'acme/shed' } }],
  ['ref-not-found', { repo: 'acme/greenhouse', ref: 'nowhere' }, { data: { ref: 'nowhere' } }],
  [
    'commit-not-in-ref',
    { repo: 'acme/greenhouse', ref: 'main', commit: 'b'.repeat(40) },
    { data: { commit: 'b'.repeat(40), ref: 'main' } },
  ],
  ['expiry-over-cap', { repo: 'acme/greenhouse', ref: 'main', expiresIn: '8d' }, {}],
])('it refuses a create with %s', async (code, input, error) => {
  const server = await startTestServer();

  const creating = server.client.previews.create({ repo: '', ref: '', ...input });

  const settled = await toSettledResult(creating);

  expect(settled).toMatchObject({ status: 'rejected', reason: { code, defined: true, ...error } });
});

test('it refuses a create of a commit with no Compose file', async () => {
  const server = await startTestServer();

  const commit = server.codeHost.addCommit({ repo: 'acme/greenhouse', ref: 'bare', files: {} });
  const creating = server.client.previews.create({ repo: 'acme/greenhouse', ref: 'bare' });

  const settled = await toSettledResult(creating);

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: {
      code: 'compose-file-missing',
      data: { commit },
    },
  });
});

test('it says that GitHub is unavailable when the code host fails', async () => {
  const server = await startTestServer();

  server.codeHost.setFailing(true);

  const creating = server.client.previews.create({ repo: 'acme/greenhouse', ref: 'main' });

  const settled = await toSettledResult(creating);

  expect(settled).toMatchObject({ status: 'rejected', reason: { code: 'github-unavailable' } });
});

test('it says that no preview has an unknown ID', async () => {
  const server = await startTestServer();

  const reading = server.client.previews.get({ previewID: 'pv_none00' });

  const settled = await toSettledResult(reading);

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: { code: 'preview-not-found', defined: true },
  });
});

test('it refuses a redeploy of an ended preview', async () => {
  const server = await startTestServer();
  const previewID = await createReadyPreview(server);

  await server.client.previews.end({ previewID });

  const redeploying = server.client.previews.redeploy({ previewID });

  const settled = await toSettledResult(redeploying);

  expect(settled).toMatchObject({ status: 'rejected', reason: { code: 'preview-ended' } });
});

test('it refuses a new ref for a preview that follows a pull request', async () => {
  const server = await startTestServer();

  const headCommit = server.codeHost.addCommit({
    repo: 'acme/greenhouse',
    ref: 'seedlings',
    files: { 'preview/compose.yaml': 'services: { web: {} }\nx-preview: { port: 80 }' },
  });

  server.codeHost.openPullRequest('acme/greenhouse', { number: 4, headCommit });

  await server.previews.syncPullRequests('acme/greenhouse');

  const [preview] = await server.client.previews.list();

  const extending = server.client.previews.extend({
    previewID: preview?.previewID ?? '',
    expiresIn: '2d',
  });

  const settled = await toSettledResult(extending);

  expect(settled).toMatchObject({ status: 'rejected', reason: { code: 'follows-pull-request' } });
});

test('it refuses a redeploy while a deploy runs', async () => {
  const server = await startTestServer();

  server.machines.setBehaviourOnce('up', { hangs: true });

  const created = await server.client.previews.create({ repo: 'acme/greenhouse', ref: 'main' });

  await waitFor(() => {
    expect(server.machines.runs).toHaveLength(2);
  });

  const redeploying = server.client.previews.redeploy({ previewID: created.previewID });

  const settled = await toSettledResult(redeploying);

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: {
      code: 'busy',
      data: { status: 'building' },
    },
  });
});

test('it refuses a command before any build', async () => {
  const server = await startTestServer();

  server.machines.setBehaviourOnce('up', { exitCode: 1 });

  const previewID = await createReadyPreview(server);

  const running = server.client.previews.run({ previewID, service: 'web', argv: ['true'] });

  const settled = await toSettledResult(running);

  expect(settled).toMatchObject({ status: 'rejected', reason: { code: 'not-running' } });
});

test('it refuses a command in an unknown service', async () => {
  const server = await startTestServer();
  const previewID = await createReadyPreview(server);

  const running = server.client.previews.run({ previewID, service: 'mail', argv: ['true'] });

  const settled = await toSettledResult(running);

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: {
      code: 'service-not-found',
      data: { services: ['web', 'db'] },
    },
  });
});

test('it says that the host has no room to wake a preview', async () => {
  const server = await startTestServer();
  const previewID = await createReadyPreview(server);
  const [machine] = await server.machines.list();

  await server.machines.sleep(machine?.name ?? '');

  server.machines.setMaxAwake(0);

  const opening = server.client.previews.open({ previewID });

  const settled = await toSettledResult(opening);

  expect(settled).toMatchObject({ status: 'rejected', reason: { code: 'machine-no-room' } });
});

test('it says that a command was interrupted when its connection drops', async () => {
  const server = await startTestServer();
  const previewID = await createReadyPreview(server);

  server.machines.setBehaviourOnce('mow', { exitCode: null });

  const running = server.client.previews.run({ previewID, service: 'web', argv: ['mow'] });

  const settled = await toSettledResult(running);

  expect(settled).toMatchObject({ status: 'rejected', reason: { code: 'run-interrupted' } });
});
