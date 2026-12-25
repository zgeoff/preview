import { expect, test } from 'bun:test';
import type { OutputChunk } from '@stickybeak/previews';
import { toSettledResult } from '@zgeoff/std';
import { readCommand } from './read-command.ts';

test('it joins each stream and reads the exit code', async () => {
  const encoder = new TextEncoder();

  const output = new ReadableStream<OutputChunk>({
    start: (controller) => {
      controller.enqueue({ stream: 'stdout', bytes: encoder.encode('see') });
      controller.enqueue({ stream: 'stderr', bytes: encoder.encode('dry') });
      controller.enqueue({ stream: 'stdout', bytes: encoder.encode('ds') });
      controller.close();
    },
  });

  const read = await readCommand({ kind: 'started', output, exitCode: Promise.resolve(3) });

  expect(read).toStrictEqual({ stdout: 'seeds', stderr: 'dry', exitCode: 3 });
});

test('it throws for a machine that is not there', async () => {
  const reading = readCommand({ kind: 'not-found' });

  const settled = await toSettledResult(reading);

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringContaining('there is no such machine') },
  });
});
