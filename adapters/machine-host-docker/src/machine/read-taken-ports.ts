import { runDockerChecked } from '../cli/run-docker.ts';
import { labels } from '../constants.ts';
import type { MachineHostContext } from '../types.ts';

// The host ports of every machine on this computer, asleep ones too, which hold theirs though
// nothing listens on them.
export async function readTakenPorts(
  ctx: MachineHostContext,
  signal: AbortSignal,
): Promise<Set<number>> {
  const output = await runDockerChecked(ctx.spawn, {
    args: [
      'volume',
      'ls',
      '--filter',
      `label=${labels.hostPort}`,
      '--format',
      `{{.Label "${labels.hostPort}"}}`,
    ],
    signal,
  });

  return new Set(
    output
      .split('\n')
      .filter((line) => line !== '')
      .map(Number),
  );
}
