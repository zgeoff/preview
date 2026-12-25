import type { RunningCommand } from '@stickybeak/previews';
import invariant from 'tiny-invariant';

// All that a started command printed, and how it ended.
export async function readRunning(running: RunningCommand | { kind: 'not-found' }) {
  invariant(running.kind === 'started');

  const chunks: Uint8Array[] = [];

  for await (const chunk of running.output) {
    chunks.push(chunk.bytes);
  }

  const output = await new Blob(chunks).text();

  const exitCode = await running.exitCode;

  return { output, exitCode };
}
