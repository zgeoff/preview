import { expect, test } from 'bun:test';
import { previewSchema } from '@stickybeak/contract';
import { resolveProgram } from '@zgeoff/rig/e2e';
import { waitFor } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import { run, start } from '@zgeoff/testing/process';

async function setupTest() {
  const directory = createTempDir('journey');

  const serverProgram = await resolveProgram('stickybeak-test-server');
  const cli = await resolveProgram('stickybeak');

  const server = await start(serverProgram.command, {
    cwd: serverProgram.cwd,
    env: { STICKYBEAK_DIR: directory.path },
    ready: { url: '/health' },
  });

  const env = { STICKYBEAK_URL: server.url, STICKYBEAK_TOKEN: 'test-token' };

  const runCLI = async (...args: string[]) => {
    const result = await run(cli.command, { args, cwd: cli.cwd, env });

    const output = result.stdout.trim().split('\n').at(-1) ?? '';
    const text = output === '' ? result.stderr : output;
    const json: unknown = JSON.parse(text);

    return { ...result, json };
  };

  return { server, runCLI };
}

test('it takes a preview from create through sleep and redeploy to its end', async () => {
  const ctx = await setupTest();
  const created = await ctx.runCLI('create', 'acme/greenhouse', '--ref', 'main');

  const previewID = previewSchema.parse(created.json).previewID;

  const ready = await ctx.runCLI('wait', previewID);

  expect(ready.json).toMatchObject({ status: 'ready' });

  const link = await fetch(`${ctx.server.url}/open/${previewID}`, { redirect: 'manual' });
  const app = await fetch(link.headers.get('location') ?? '');
  const appText = await app.text();

  expect({ status: link.status, appText }).toStrictEqual({ status: 302, appText: 'the app' });

  const logs = await ctx.runCLI('logs', previewID);

  expect(logs.json).toMatchObject({ isEnd: true });

  const ran = await ctx.runCLI('run', previewID, 'web', '--', 'echo', 'hello');

  expect(ran.json).toMatchObject({ exitCode: 0, stdout: 'hello\n' });

  await ctx.server.write(`advance ${31 * 60_000}\n`);

  await waitFor(async () => {
    const read = await ctx.runCLI('get', previewID);

    expect(read.json).toMatchObject({ status: 'asleep' });
  });

  const woken = await ctx.runCLI('open', previewID);

  expect(woken.json).toMatchObject({ status: 'ready' });

  const extended = await ctx.runCLI('extend', previewID, '--expires-in', '3d');

  expect(extended.json).toMatchObject({ expiresAt: '2026-01-08T09:31:00.000Z' });

  await ctx.runCLI('redeploy', previewID);

  const redeployed = await ctx.runCLI('wait', previewID);

  expect(redeployed.json).toMatchObject({ status: 'ready' });

  const ended = await ctx.runCLI('end', previewID);
  const afterEnd = await ctx.runCLI('run', previewID, 'web', '--', 'true');

  const endedStatus = previewSchema.parse(ended.json).status;

  expect({ status: endedStatus, exitCode: afterEnd.exitCode }).toStrictEqual({
    status: 'ended',
    exitCode: 1,
  });
});
