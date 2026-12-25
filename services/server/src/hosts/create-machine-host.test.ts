import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { startTestImpz } from '@stickybeak/machine-host-impz/test-utils';
import type { TestImpzOptions } from '@stickybeak/machine-host-impz/test-utils';
import { createFakeCodeHost } from '@stickybeak/previews/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { parseServerConfig } from '../config/parse-server-config.ts';
import { startServer } from '../start-server.ts';
import { buildConfigText } from '../test-utils/build-config-text.ts';

// The server with the impz adapter it builds from its config, over a test impd. It writes the
// token file that each test names.
async function setupTest(options: TestImpzOptions = {}) {
  const impz = await startTestImpz(options);

  onTestFinished(impz.impd.stop);

  const directory = createTempDir('machine-host').path;
  const tokenFile = join(directory, 'impz-token');

  const start = async () => {
    const text = buildConfigText(join(directory, 'stickybeak.db'))
      .replace('url: https://impz.test', `url: ${impz.impd.url}`)
      .replace('tokenFile: /run/secrets/impz-token', `tokenFile: ${tokenFile}`);

    const parsed = parseServerConfig(text);

    invariant(parsed.kind === 'ok');

    const started = await startServer({
      config: parsed.config,
      codeHost: createFakeCodeHost(),
      fetch,
      openSocket: (url) => new WebSocket(url),
      clock: createFakeClock({ startMs: 0 }),
      log: () => {},
    });

    if (started.kind === 'started') {
      onTestFinished(() => started.server.stop());
    }

    return started;
  };

  return { ...impz, tokenFile, start };
}

test('it starts on an impz host with HTTPS and a token of its project', async () => {
  const ctx = await setupTest();

  await Bun.write(ctx.tokenFile, `${ctx.token}\n`);

  const started = await ctx.start();

  expect(started.kind).toBe('started');
});

test('it refuses to start with a token file it cannot read', async () => {
  const ctx = await setupTest();
  const started = await ctx.start();

  expect(started).toStrictEqual({
    kind: 'refused',
    message: `machines.tokenFile: the server can't read ${ctx.tokenFile}. Name a file that it can read.`,
  });
});

test('it refuses to start with an empty token file', async () => {
  const ctx = await setupTest();

  await Bun.write(ctx.tokenFile, '\n');

  const started = await ctx.start();

  expect(started).toStrictEqual({
    kind: 'refused',
    message: `machines.tokenFile: there is no token at ${ctx.tokenFile}. Write an impz token there.`,
  });
});

test('it refuses to start with a token that impz answers 401 to', async () => {
  const ctx = await setupTest();

  await Bun.write(ctx.tokenFile, 'kiln-key-123');

  const started = await ctx.start();

  expect(started).toStrictEqual({
    kind: 'refused',
    message: `machines.tokenFile: impz answered 401 to the token in ${ctx.tokenFile}. Make a new token and write it there.`,
  });
});

test.each([
  ['no HTTPS domain', { hasHTTPS: false }, 'has no HTTPS domain'],
  ['a missing feature', { features: { projects: false } }, 'lacks projects. Upgrade it'],
])('it refuses to start on an impz host with %s', async (_title, options, message) => {
  const ctx = await setupTest(options);

  await Bun.write(ctx.tokenFile, ctx.token);

  const started = await ctx.start();

  expect(started).toStrictEqual({ kind: 'refused', message: expect.stringContaining(message) });
});

test('it refuses to start on an impz host that cannot enforce an egress policy', async () => {
  const ctx = await setupTest();

  await Bun.write(ctx.tokenFile, ctx.token);

  const info = await ctx.impd.client.system.info();

  ctx.impd.fail('system/info', {
    status: 200,
    body: { json: { ...info, egress: { isEnforced: false } } },
  });

  const started = await ctx.start();

  expect(started).toStrictEqual({
    kind: 'refused',
    message: expect.stringContaining("can't enforce an egress policy"),
  });
});

test('it refuses to start when the impz host gives no usable answer', async () => {
  const ctx = await setupTest();

  await Bun.write(ctx.tokenFile, ctx.token);

  ctx.impd.fail('system/info', { status: 502, body: 'bad gateway' });

  const started = await ctx.start();

  expect(started).toStrictEqual({
    kind: 'refused',
    message: expect.stringContaining("machines.url: the server can't use the impz host"),
  });
});
