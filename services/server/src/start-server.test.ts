import { expect, onTestFinished, test } from 'bun:test';
import { cp } from 'node:fs/promises';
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
  const app = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('the app') });

  onTestFinished(() => app.stop(true));

  const parsed = parseServerConfig(buildConfigText(join(directory.path, 'stickybeak.db')));

  invariant(parsed.kind === 'ok');

  return {
    config: parsed.config,
    directory: directory.path,
    machines: createFakeMachineHost({ buildURL: () => app.url.origin }),
    codeHost: createFakeCodeHost(),
    fetch,
    clock: createFakeClock({ startMs: 0 }),
    log: () => {},
  };
}

test('it refuses to start with impz machines, which it has no adapter for', async () => {
  const ctx = setupTest();
  const { machines: _, ...dependencies } = ctx;

  const started = await startServer(dependencies);

  expect(started).toStrictEqual({
    kind: 'refused',
    message: [
      "machines.kind: this version doesn't include the impz machine host.",
      'Set machines.kind to docker.',
    ].join('\n'),
  });
});

test('it refuses to start with a secret whose value file it cannot read', async () => {
  const ctx = setupTest();
  const { machines: _, ...dependencies } = ctx;
  const valueFile = join(ctx.directory, 'absent');

  const started = await startServer({
    ...dependencies,
    config: {
      ...ctx.config,
      machines: {
        kind: 'docker',
        deployment: 'kiln',
        allowPrivileged: true,
        maxAwake: 2,
        secrets: { mail: { variable: 'MAIL_API_KEY', valueFile } },
      },
    },
  });

  expect(started).toStrictEqual({
    kind: 'refused',
    message: `machines.secrets.mail.valueFile: the server can't read ${valueFile}. Name a file that it can read.`,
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

test('it runs a deploy once more, from its first step, after the server is killed during the build', async () => {
  const ctx = setupTest();

  const commit = ctx.codeHost.addCommit({
    repo: 'acme/greenhouse',
    ref: 'main',
    files: { 'preview/compose.yaml': 'services:\n  web: {}\n' },
  });

  ctx.machines.setBehaviourOnce('up', { hangs: true });

  const first = await startServer(ctx);

  invariant(first.kind === 'started');
  onTestFinished(() => first.server.stop());

  const created = await first.server.previews.create({ repo: 'acme/greenhouse', ref: 'main' });

  invariant(created.kind === 'ok');

  await waitFor(() => {
    expect(ctx.machines.runs.at(-1)?.argv).toContain('up');
  });

  // a killed process leaves the database and its write-ahead log as they are on disk
  const copy = createTempDir('killed-server');

  await cp(ctx.directory, copy.path, { recursive: true });

  const before = { reads: ctx.codeHost.filesRead.length, ensures: ctx.machines.specs.length };

  const second = await startServer({
    ...ctx,
    config: { ...ctx.config, databasePath: join(copy.path, 'stickybeak.db') },
  });

  invariant(second.kind === 'started');
  onTestFinished(() => second.server.stop());

  const waited = await second.server.previews.wait(created.preview.previewID);

  expect({
    waited,
    reads: ctx.codeHost.filesRead.length - before.reads,
    ensures: ctx.machines.specs.length - before.ensures,
  }).toMatchObject({
    waited: { preview: { status: 'ready', deployedCommit: commit } },
    reads: 1,
    ensures: 1,
  });
});

test('it fails a deploy when the server is killed again while the deploy runs once more', async () => {
  const ctx = setupTest();

  ctx.codeHost.addCommit({
    repo: 'acme/greenhouse',
    ref: 'main',
    files: { 'preview/compose.yaml': 'services:\n  web: {}\n' },
  });

  ctx.machines.setBehaviour((run) => (run.argv.includes('up') ? { hangs: true } : undefined));

  const first = await startServer(ctx);

  invariant(first.kind === 'started');
  onTestFinished(() => first.server.stop());

  const created = await first.server.previews.create({ repo: 'acme/greenhouse', ref: 'main' });

  invariant(created.kind === 'ok');

  await waitFor(() => {
    expect(ctx.machines.runs.filter((run) => run.argv.includes('up'))).toHaveLength(1);
  });

  const firstCopy = createTempDir('killed-server');

  await cp(ctx.directory, firstCopy.path, { recursive: true });

  const second = await startServer({
    ...ctx,
    config: { ...ctx.config, databasePath: join(firstCopy.path, 'stickybeak.db') },
  });

  invariant(second.kind === 'started');
  onTestFinished(() => second.server.stop());

  await waitFor(() => {
    expect(ctx.machines.runs.filter((run) => run.argv.includes('up'))).toHaveLength(2);
  });

  const secondCopy = createTempDir('killed-server');

  await cp(firstCopy.path, secondCopy.path, { recursive: true });

  const third = await startServer({
    ...ctx,
    config: { ...ctx.config, databasePath: join(secondCopy.path, 'stickybeak.db') },
  });

  invariant(third.kind === 'started');
  onTestFinished(() => third.server.stop());

  const read = await third.server.previews.read(created.preview.previewID);

  expect(read).toMatchObject({
    preview: {
      status: 'failed',
      failure: { step: 'build', message: 'The service stopped twice during this deploy.' },
    },
  });
});
