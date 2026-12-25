import { expect, onTestFinished, test } from 'bun:test';
import { createHmac } from 'node:crypto';
import { join } from 'node:path';
import { createTestApp } from '@stickybeak/code-host-github/test-utils';
import { createFakeMachineHost } from '@stickybeak/previews/test-utils';
import { waitFor } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { parseServerConfig } from '../config/parse-server-config.ts';
import { startServer } from '../start-server.ts';
import { buildConfigText } from '../test-utils/build-config-text.ts';

interface ConfigChanges {
  readonly repo?: string;
  readonly appKeyFile?: string;
  readonly secretFile?: string;
  readonly webhookListen?: string;
}

// The server with the GitHub adapter it builds from its config, over a fake GitHub, with a
// stand-in machine host.
async function setupTest() {
  const app = await createTestApp();

  const directory = createTempDir('code-host').path;
  const secretFile = join(directory, 'webhook-secret');
  const preview = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('ok') });

  onTestFinished(() => preview.stop(true));

  await Bun.write(secretFile, 'kiln-secret\n');

  const machines = createFakeMachineHost({ buildURL: () => preview.url.origin });
  const log: string[] = [];

  const start = async (changes: ConfigChanges = {}) => {
    const webhook =
      changes.webhookListen === undefined
        ? ''
        : `\n  webhook: { listen: '${changes.webhookListen}', secretFile: '${changes.secretFile ?? secretFile}' }`;

    const text = buildConfigText(join(directory, 'stickybeak.db'))
      .replace('name: acme/greenhouse', `name: '${changes.repo ?? 'acme/greenhouse'}'`)
      .replace('appClientID: Iv23example', `appClientID: ${app.appClientID}`)
      .replace(
        'appKeyFile: /run/secrets/app-key',
        `appKeyFile: ${changes.appKeyFile ?? app.appKeyFile}${webhook}`,
      );

    const parsed = parseServerConfig(text);

    invariant(parsed.kind === 'ok');

    const started = await startServer({
      config: parsed.config,
      machines,
      fetch: app.fetch,
      openSocket: (url) => new WebSocket(url),
      clock: app.clock,
      log: (message) => {
        log.push(message);
      },
    });

    if (started.kind === 'started') {
      onTestFinished(() => started.server.stop());
    }

    return started;
  };

  const createRepo = (fullName: string) => {
    app.github.repos.seed({
      fullName,
      private: true,
      files: { 'preview/compose.yaml': 'services:\n  web: {}\n' },
    });
  };

  return { ...app, machines, log, start, createRepo, directory };
}

test("it comments on a pull request, deploys it from its link with GitHub's source, and ends it on close", async () => {
  const ctx = await setupTest();

  ctx.createRepo('acme/greenhouse');

  const pull = ctx.github.pulls.seed({ repo: 'acme/greenhouse', files: { 'a.txt': 'a' } });

  const started = await ctx.start();

  invariant(started.kind === 'started');

  await waitFor(() => {
    expect(ctx.github.issueComments.list()).toHaveLength(1);
  });

  const [comment] = ctx.github.issueComments.list();
  const path = /\/open\/pv_\w+/u.exec(comment?.body ?? '')?.[0];

  invariant(path !== undefined);

  const link = `${started.server.url}${path}`;

  await waitFor(async () => {
    const response = await fetch(link, { redirect: 'manual' });

    expect(response.status).toBe(302);
  });

  const unpack = ctx.machines.runs.find((run) => run.argv.join(' ').includes('tar -xz'));

  expect(unpack?.stdin).toBeString();

  ctx.github.pulls.update({ repo: 'acme/greenhouse', number: pull.number }, { state: 'closed' });
  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect(ctx.github.issueComments.list()).toMatchObject([
      { body: '<!-- preview -->\n**Preview:** ended.' },
    ]);
  });

  expect(ctx.machines.removed).toHaveLength(1);
});

test('it makes under 2500 requests to poll 20 repos for an hour', async () => {
  const ctx = await setupTest();

  for (let index = 0; index < 20; index += 1) {
    ctx.createRepo(`acme/repo-${index}`);
    ctx.github.pulls.seed({ repo: `acme/repo-${index}`, files: { 'a.txt': 'a' } });
  }

  const countLists = () =>
    ctx.github.requests.filter((request) => request.path.includes('/pulls?state=open')).length;

  await ctx.start({ repo: 'acme/*' });

  // one read every 3 seconds, so each repo once a minute
  for (let read = 1; read <= 1200; read += 1) {
    while (countLists() < read) {
      await new Promise<void>((resolve) => {
        setImmediate(resolve);
      });
    }

    ctx.clock.advance(3000);
  }

  expect({ lists: countLists(), requests: ctx.github.requests.length }).toMatchObject({
    lists: expect.toBeWithin(1200, 1202),
    requests: expect.toBeWithin(1200, 2500),
  });
});

test('it reads a repo again at once on a signed delivery', async () => {
  const ctx = await setupTest();

  ctx.createRepo('acme/greenhouse');

  const started = await ctx.start({ webhookListen: '127.0.0.1:0' });

  invariant(started.kind === 'started');
  invariant(started.server.webhookURL !== null);

  await waitFor(() => {
    expect(ctx.github.requests.map((request) => request.path)).toContain(
      '/repos/acme/greenhouse/pulls?state=open&per_page=100',
    );
  });

  ctx.github.pulls.seed({ repo: 'acme/greenhouse', files: { 'a.txt': 'a' } });

  const body = JSON.stringify({ repository: { full_name: 'acme/greenhouse' } });
  const signature = createHmac('sha256', 'kiln-secret').update(body).digest('hex');

  const response = await fetch(`${started.server.webhookURL}/webhook`, {
    method: 'POST',
    headers: { 'x-hub-signature-256': `sha256=${signature}` },
    body,
  });

  await waitFor(() => {
    expect(ctx.github.issueComments.list()).toHaveLength(1);
  });

  expect(response.status).toBe(202);
});

test.each([
  ['every minute without a webhook', {}, 30_000],
  ['every 5 minutes with a webhook', { webhookListen: '127.0.0.1:0' }, 150_000],
])('it polls each repo %s', async (_title, changes, gapMs) => {
  const ctx = await setupTest();

  ctx.createRepo('acme/kiln');
  ctx.createRepo('acme/urn');

  await ctx.start({ ...changes, repo: 'acme/*' });

  await waitFor(() => {
    expect(ctx.clock.delays).toContain(gapMs);
  });
});

test('it refuses to start with no key file for the App', async () => {
  const ctx = await setupTest();

  const appKeyFile = join(ctx.directory, 'missing.pem');

  const started = await ctx.start({ appKeyFile });

  expect(started).toStrictEqual({
    kind: 'refused',
    message: `github.appKeyFile: there is no file at ${appKeyFile}.`,
  });
});

test('it refuses to start with a key file that holds no key', async () => {
  const ctx = await setupTest();

  const appKeyFile = join(ctx.directory, 'bad.pem');

  await Bun.write(appKeyFile, 'hello');

  const started = await ctx.start({ appKeyFile });

  expect(started).toStrictEqual({
    kind: 'refused',
    message: `github.appKeyFile: ${appKeyFile} holds no RSA private key.`,
  });
});

test('it refuses to start with no secret for the webhook', async () => {
  const ctx = await setupTest();

  const secretFile = join(ctx.directory, 'missing');

  const started = await ctx.start({ webhookListen: '127.0.0.1:0', secretFile });

  expect(started).toStrictEqual({
    kind: 'refused',
    message: `github.webhook.secretFile: there is no secret at ${secretFile}.`,
  });
});

test('it refuses to start when the webhook cannot listen on its address', async () => {
  const ctx = await setupTest();

  const taken = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response() });

  onTestFinished(() => taken.stop(true));

  const started = await ctx.start({ webhookListen: `127.0.0.1:${taken.port}` });

  expect(started).toStrictEqual({
    kind: 'refused',
    message: expect.stringContaining('github.webhook.listen: could not listen.'),
  });
});

test('it refuses to start with a key file it cannot read', async () => {
  const ctx = await setupTest();
  const started = await ctx.start({ appKeyFile: ctx.directory });

  expect(started).toStrictEqual({
    kind: 'refused',
    message: `github.appKeyFile: the server can't read ${ctx.directory}. Name a file that it can read.`,
  });
});

test('it refuses to start with a webhook secret it cannot read', async () => {
  const ctx = await setupTest();
  const started = await ctx.start({ webhookListen: '127.0.0.1:0', secretFile: ctx.directory });

  expect(started).toStrictEqual({
    kind: 'refused',
    message: `github.webhook.secretFile: the server can't read ${ctx.directory}. Name a file that it can read.`,
  });
});
