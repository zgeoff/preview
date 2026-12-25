import { expect, test } from 'bun:test';
import { readRunning } from './read-running.ts';

test('it gives the output of a command as one text, with its exit code', async () => {
  const output = new ReadableStream({
    start: (controller) => {
      controller.enqueue({ stream: 'stdout', bytes: new TextEncoder().encode('sown ') });
      controller.enqueue({ stream: 'stderr', bytes: new TextEncoder().encode('late') });
      controller.close();
    },
  });

  const read = await readRunning({ kind: 'started', output, exitCode: Promise.resolve(3) });

  expect(read).toStrictEqual({ output: 'sown late', exitCode: 3 });
});
