import { expect, onTestFinished, test } from 'bun:test';
import { join, resolve } from 'node:path';
import { createTempDir, writeTreeFiles } from '@zgeoff/testing/fs';
import { run, start } from '@zgeoff/testing/process';
import { packPackages } from '../../../scripts/release/pack-packages.ts';
import { startStubHosts } from '../src/test-utils/start-stub-hosts.ts';

// Both tarballs installed into an empty project outside the repo, as an operator installs them from
// npm.
async function setupTest() {
  const root = resolve(import.meta.dir, '../../..');
  const tarballs = createTempDir('tarballs').path;
  const project = createTempDir('install').path;

  const packed = await packPackages(root, tarballs);

  await writeTreeFiles(project, { 'package.json': '{ "private": true }' });

  const installed = await run(['bun'], {
    args: ['add', ...packed.map((entry) => join(tarballs, entry.file))],
    cwd: project,
  });

  const bin = join(project, 'node_modules/.bin');

  return { packed, installed, project, bin };
}

test('it installs and runs the packed command and server', async () => {
  const ctx = await setupTest();

  const directory = createTempDir('server').path;

  const hosts = await startStubHosts({
    directory,
    seenAs: directory,
    listen: '127.0.0.1:0',
    databasePath: join(directory, 'stickybeak.db'),
  });

  onTestFinished(hosts.stop);

  const version = await run([join(ctx.bin, 'stickybeak')], {
    args: ['--version'],
    cwd: ctx.project,
  });

  const refused = await run([join(ctx.bin, 'stickybeak-server')], { cwd: ctx.project });

  const server = await start([join(ctx.bin, 'stickybeak-server'), '--config', hosts.configPath], {
    cwd: ctx.project,
    ready: { stdout: /^listening on /u },
  });

  const url = server.readyLine?.replace('listening on ', '') ?? '';

  const health = await fetch(`${url}/health`);

  const modules = [
    ...new Bun.Glob('@stickybeak/*/package.json').scanSync(`${ctx.project}/node_modules`),
  ];

  const shipped = [...new Bun.Glob('@stickybeak/*/dist/*').scanSync(`${ctx.project}/node_modules`)];

  expect({
    installed: ctx.installed.exitCode,
    version: version.stdout.trim(),
    refused: { exitCode: refused.exitCode, stderr: refused.stderr },
    health: health.status,
    modules: modules.toSorted(),
    shipped: shipped.toSorted(),
  }).toStrictEqual({
    installed: 0,
    version: String(ctx.packed[0]?.version),
    refused: { exitCode: 1, stderr: 'Name the config file with --config <path>.\n' },
    health: 200,
    modules: ['@stickybeak/cli/package.json', '@stickybeak/server/package.json'],
    shipped: [
      '@stickybeak/cli/dist/THIRD-PARTY-NOTICES.txt',
      '@stickybeak/cli/dist/stickybeak.js',
      '@stickybeak/server/dist/THIRD-PARTY-NOTICES.txt',
      '@stickybeak/server/dist/stickybeak-server.js',
    ],
  });
});
