import type { RunningCommand } from '@stickybeak/previews';

export interface ReadCommand {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number | null;
}

// Reads a command to its end.
export async function readCommand(
  running: RunningCommand | { kind: 'not-found' },
): Promise<ReadCommand> {
  if (running.kind === 'not-found') {
    throw new Error('there is no such machine');
  }

  const chunks: Record<'stdout' | 'stderr', Uint8Array[]> = { stdout: [], stderr: [] };

  for await (const chunk of running.output) {
    chunks[chunk.stream].push(chunk.bytes);
  }

  return {
    stdout: await new Blob(chunks.stdout).text(),
    stderr: await new Blob(chunks.stderr).text(),
    exitCode: await running.exitCode,
  };
}
