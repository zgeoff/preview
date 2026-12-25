import { expect, test } from 'bun:test';
import { startCLI } from './start-cli.ts';

function setupTest() {
  const written = { stdout: '', stderr: '' };

  const io = {
    writeStdout: (text: string) => {
      written.stdout += text;
    },
    writeStderr: (text: string) => {
      written.stderr += text;
    },
    readTextFile: () => Promise.reject(new Error('no such file')),
  };

  return { written, io };
}

test('it refuses a command with no server address', async () => {
  const ctx = setupTest();

  const exitCode = await startCLI({ argv: ['list'], env: {}, version: '1.0.0', io: ctx.io });

  expect({ exitCode, ...ctx.written }).toStrictEqual({
    exitCode: 2,
    stdout: '',
    stderr: `{"error":{"kind":"usage","message":"Set STICKYBEAK_URL to the server's address, such as http://127.0.0.1:8417."}}\n`,
  });
});

test('it prints help with no server address', async () => {
  const ctx = setupTest();

  const exitCode = await startCLI({ argv: ['--help'], env: {}, version: '1.0.0', io: ctx.io });

  expect({ exitCode, stdout: ctx.written.stdout }).toStrictEqual({
    exitCode: 0,
    stdout: expect.stringContaining('create'),
  });
});

test('it refuses a token file that it cannot read', async () => {
  const ctx = setupTest();

  const exitCode = await startCLI({
    argv: ['list', '--human'],
    env: { STICKYBEAK_URL: 'http://127.0.0.1:1', STICKYBEAK_TOKEN_FILE: '/nowhere/token' },
    version: '1.0.0',
    io: ctx.io,
  });

  expect({ exitCode, stderr: ctx.written.stderr }).toStrictEqual({
    exitCode: 2,
    stderr: 'STICKYBEAK_TOKEN_FILE: cannot read /nowhere/token.\n',
  });
});
