import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, symlink, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { previewSchema } from '@stickybeak/contract';
import { createDeploymentName, removeDeployment } from '@stickybeak/machine-host-docker/test-utils';
import { waitFor } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import { createFakeGitHub } from '@zgeoff/testing/github';
import { run, start } from '@zgeoff/testing/process';
import invariant from 'tiny-invariant';

async function setupTest() {
  const repoRoot = resolve(import.meta.dir, '../../..');

  const composeText = `x-preview:
  port: 8080
services:
  web:
    build: { context: .., dockerfile: web/Dockerfile }
    ports: ['8080:3000']
  db:
    image: redis:8-alpine
    command: ['redis-server', '--appendonly', 'yes']
    volumes: ['data:/data']
volumes:
  data: {}
`;

  const dockerfile = `FROM busybox:1.37
COPY web/index.html /www/index.html
CMD ["httpd", "-f", "-p", "3000", "-h", "/www"]
`;

  const directory = createTempDir('journey-docker');
  const deployment = createDeploymentName();
  const github = createFakeGitHub();
  const fake = github.startServer();
  const app = github.apps.seed({ clientID: 'Iv1.kiln', slug: 'stickybeak-kiln' });

  github.installations.seed({
    appID: app.id,
    account: 'acme',
    permissions: { contents: 'read', pull_requests: 'write' },
  });

  github.repos.seed({
    fullName: 'acme/greenhouse',
    private: true,
    files: {
      'preview/compose.yaml': composeText,
      'web/Dockerfile': dockerfile,
      'web/index.html': 'the greenhouse\n',
    },
  });

  const appKeyFile = join(directory.path, 'app.pem');
  const configPath = join(directory.path, 'stickybeak.yaml');

  const sha256 = new Bun.CryptoHasher('sha256').update('test-token').digest('hex');

  await Bun.write(appKeyFile, app.privateKey);

  await Bun.write(
    configPath,
    `publicURL: http://127.0.0.1:8417
databasePath: ${join(directory.path, 'stickybeak.db')}
tokens:
  - name: test
    sha256: ${sha256}
repos:
  - name: acme/greenhouse
github:
  appClientID: ${app.clientID}
  appKeyFile: ${appKeyFile}
machines:
  kind: docker
  deployment: ${deployment}
  allowPrivileged: true
`,
  );

  // the server reaches Docker through a link, which a test removes to take the daemon away
  // a socket's path holds 107 bytes at most, which a test's temp folder can pass
  const socketDirectory = await mkdtemp('/tmp/stickybeak-');

  onTestFinished(() => rm(socketDirectory, { recursive: true, force: true }));

  const dockerSocket = join(socketDirectory, 'docker.sock');

  await symlink('/var/run/docker.sock', dockerSocket);

  const server = await start(['bun', 'services/server/src/test-utils/run-docker-server.ts'], {
    cwd: repoRoot,
    env: { GITHUB_URL: fake.url, CONFIG: configPath, DOCKER_HOST: `unix://${dockerSocket}` },
    ready: { url: '/health' },
  });

  // the server stops before the machines go, so a deploy that still runs makes none afterwards
  onTestFinished(async () => {
    await server.stop();

    await removeDeployment(deployment);
  });

  const env = { STICKYBEAK_URL: server.url, STICKYBEAK_TOKEN: 'test-token' };

  const runCLI = async (...args: string[]) => {
    const result = await run(['bun', 'apps/cli/src/main.ts'], { args, cwd: repoRoot, env });

    const output = result.stdout.trim().split('\n').at(-1) ?? '';
    const text = output === '' ? result.stderr : output;
    const json: unknown = JSON.parse(text);

    return { ...result, json };
  };

  const runInDB = (previewID: string, ...args: string[]) =>
    runCLI('run', previewID, 'db', '--', 'redis-cli', ...args);

  return { server, deployment, dockerSocket, runCLI, runInDB };
}

test('it takes a Compose app with a database from create to its end on Docker machines', async () => {
  const ctx = await setupTest();
  const created = await ctx.runCLI('create', 'acme/greenhouse', '--ref', 'main');

  const previewID = previewSchema.parse(created.json).previewID;

  // each `wait` of the CLI returns once the deploy settles
  const ready = await ctx.runCLI('wait', previewID);

  expect(ready.json).toMatchObject({ status: 'ready' });

  const url = previewSchema.parse(ready.json).url;

  invariant(url !== null);

  const page = await run(['curl', '--silent', '--fail', url]);
  const build = await ctx.runCLI('logs', previewID);
  const log = await ctx.runCLI('logs', previewID, '--service', 'db');
  const written = await ctx.runInDB(previewID, 'set', 'fern', 'watered');

  expect({
    page: page.stdout,
    build: build.json,
    log: log.stdout,
    written: written.json,
  }).toMatchObject({
    page: 'the greenhouse\n',
    build: { isEnd: true },
    log: expect.stringContaining('Ready to accept connections'),
    written: { exitCode: 0, stdout: 'OK\n' },
  });

  await ctx.server.write(`advance ${31 * 60_000}\n`);

  // the idle pass runs each minute
  await waitFor(
    async () => {
      const read = await ctx.runCLI('get', previewID);

      expect(read.json).toMatchObject({ status: 'asleep' });
    },
    { timeoutMs: 150_000, intervalMs: 2000 },
  );

  const woken = await ctx.runCLI('open', previewID);
  const kept = await ctx.runInDB(previewID, 'get', 'fern');

  expect({ woken: woken.json, kept: kept.json }).toMatchObject({
    woken: { status: 'ready', url },
    kept: { stdout: 'watered\n' },
  });

  await ctx.runCLI('redeploy', previewID);

  const redeployed = await ctx.runCLI('wait', previewID);
  const gone = await ctx.runInDB(previewID, 'get', 'fern');

  expect({ redeployed: redeployed.json, gone: gone.json }).toMatchObject({
    redeployed: { status: 'ready', url },
    gone: { exitCode: 0, stdout: '\n' },
  });

  const ended = await ctx.runCLI('end', previewID);

  const left = await run([
    'docker',
    'volume',
    'ls',
    '--quiet',
    '--filter',
    `label=stickybeak.deployment=${ctx.deployment}`,
  ]);

  expect({ ended: ended.json, left: left.stdout }).toMatchObject({
    ended: { status: 'ended' },
    left: '',
  });
});

test('it turns /health unhealthy within 60 seconds of the Docker daemon going away', async () => {
  const ctx = await setupTest();

  await unlink(ctx.dockerSocket);

  const unhealthy = await fetch(`${ctx.server.url}/health`, {
    signal: AbortSignal.timeout(60_000),
  });

  expect(unhealthy.status).toBe(503);
});
