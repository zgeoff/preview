import { expect, test } from 'bun:test';
import { readDocker } from './read-docker.ts';

test('it gives what the command prints', async () => {
  const output = await readDocker(['version', '--format', '{{.Server.Os}}']);

  expect(output).toBe('linux\n');
});

test('it throws for a command that fails', async () => {
  const reading = readDocker(['volume', 'inspect', 'stickybeak.no-such-volume']);

  await expect(reading).rejects.toThrow('docker volume inspect stickybeak.no-such-volume exited 1');
});
