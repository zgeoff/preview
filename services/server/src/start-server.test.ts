import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { createFakeCodeHost, createFakeMachineHost } from '@stickybeak/previews/test-utils';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { parseServerConfig } from './config/parse-server-config.ts';
import { startServer } from './start-server.ts';
import { buildConfigText } from './test-utils/build-config-text.ts';
import { createReadyPreview } from './test-utils/create-ready-preview.ts';
import { startTestServer } from './test-utils/start-test-server.ts';

function setupTest() {
  const directory = createTempDir('start-server');
  const parsed = parseServerConfig(buildConfigText(join(directory.path, 'stickybeak.db')));

  invariant(parsed.kind === 'ok');

  return {
    config: parsed.config,
    machines: createFakeMachineHost(),
    codeHost: createFakeCodeHost(),
    clock: createFakeClock({ startMs: 0 }),
    log: () => {},
  };
}

test('it refuses to start with no adapter for the machine host or for GitHub', async () => {
  const ctx = setupTest();

  const started = await startServer({ ...ctx, machines: null, codeHost: null });

  expect(started).toStrictEqual({
    kind: 'refused',
    message: [
      "machines.kind: this version doesn't include the impz machine host.",
      "github: this version doesn't include the GitHub adapter.",
      'This version of stickybeak cannot deploy a real preview yet.',
    ].join('\n'),
  });
});

test('it refuses to start on a database that another server holds', async () => {
  const ctx = setupTest();

  const first = await startServer(ctx);

  invariant(first.kind === 'started');

  const second = await startServer(ctx);

  await first.server.stop();

  expect(second).toStrictEqual({
    kind: 'refused',
    message: expect.stringContaining('another server holds'),
  });
});

test('it ends an expired preview on its expiry loop', async () => {
  const server = await startTestServer();
  const previewID = await createReadyPreview(server);

  server.clock.advance(25 * 3_600_000);

  await waitFor(async () => {
    const read = await server.client.previews.get({ previewID });

    expect(read.status).toBe('ended');
  });
});

test('it logs a failed request without the text of its error', async () => {
  const server = await startTestServer();
  const previewID = await createReadyPreview(server);

  server.machines.failNextList();

  const response = await fetch(`${server.url}/open/${previewID}`);

  expect({ status: response.status, log: server.log.at(-1) }).toStrictEqual({
    status: 500,
    log: 'a request failed: Error',
  });
});

test('it runs a deploy again after a restart on the same database', async () => {
  const ctx = setupTest();

  const commit = ctx.codeHost.addCommit({
    repo: 'acme/greenhouse',
    ref: 'main',
    files: { 'preview/compose.yaml': 'services:\n  web: {}\n' },
  });

  ctx.machines.holdNextEnsure();

  const first = await startServer(ctx);

  invariant(first.kind === 'started');

  await first.server.previews.create({ repo: 'acme/greenhouse', ref: 'main' });

  await waitFor(() => {
    expect(ctx.machines.specs).toHaveLength(1);
  });

  await first.server.stop();

  const second = await startServer(ctx);

  invariant(second.kind === 'started');
  onTestFinished(() => second.server.stop());

  await waitFor(() => {
    expect(ctx.machines.specs).toHaveLength(2);
  });

  const listed = await second.server.previews.list();

  expect(listed).toMatchObject([{ commit }]);
});
