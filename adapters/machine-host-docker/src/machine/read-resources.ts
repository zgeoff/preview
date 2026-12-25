import { parseContainers } from '../cli/parse-containers.ts';
import type { Container } from '../cli/parse-containers.ts';
import { parseVolumes } from '../cli/parse-volumes.ts';
import type { Volume } from '../cli/parse-volumes.ts';
import { runDocker, runDockerChecked } from '../cli/run-docker.ts';
import { labels } from '../constants.ts';
import { DockerError } from '../docker-error.ts';
import type { MachineHostContext } from '../types.ts';

export interface Resources {
  readonly volumes: readonly Volume[];
  readonly containers: readonly Container[];
}

// This deployment's volumes and containers, of one machine or of all.
export async function readResources(
  ctx: MachineHostContext,
  signal: AbortSignal,
  name?: string,
): Promise<Resources> {
  const filters = [
    '--filter',
    `label=${labels.deployment}=${ctx.deployment}`,
    ...(name === undefined ? [] : ['--filter', `label=${labels.machine}=${name}`]),
  ];

  const volumeNames = await readIDs(ctx, signal, ['volume', 'ls', '--quiet', ...filters]);

  const containerIDs = await readIDs(ctx, signal, [
    'ps',
    '--all',
    '--quiet',
    '--no-trunc',
    ...filters,
  ]);

  const volumes = await readInspected(ctx, signal, ['volume', 'inspect'], volumeNames);
  const containers = await readInspected(ctx, signal, ['container', 'inspect'], containerIDs);

  return { volumes: parseVolumes(volumes), containers: parseContainers(containers) };
}

async function readIDs(
  ctx: MachineHostContext,
  signal: AbortSignal,
  args: readonly string[],
): Promise<string[]> {
  const output = await runDockerChecked(ctx.spawn, { args, signal });

  return output.split('\n').filter((line) => line !== '');
}

async function readInspected(
  ctx: MachineHostContext,
  signal: AbortSignal,
  command: readonly string[],
  ids: readonly string[],
): Promise<string> {
  if (ids.length === 0) {
    return '';
  }

  const result = await runDocker(ctx.spawn, { args: [...command, ...ids], signal });

  // one that went away since the list is left out of the answer, which still holds the others
  if (result.exitCode !== 0 && !/no such/iu.test(result.stderr)) {
    throw new DockerError(`docker ${command.join(' ')} failed: ${result.stderr.trim()}`);
  }

  return result.stdout;
}
