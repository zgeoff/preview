import { expect, test } from 'bun:test';
import { join } from 'node:path';

test('it says that the service is not built yet when it starts', async () => {
  const server = Bun.spawn(['bun', join(import.meta.dir, 'main.ts')], { stderr: 'pipe' });

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(server.stdout).text(),
    new Response(server.stderr).text(),
    server.exited,
  ]);

  expect({ stdout, stderr, exitCode }).toStrictEqual({
    stdout: 'stickybeak is not built yet\n',
    stderr: '',
    exitCode: 0,
  });
});
