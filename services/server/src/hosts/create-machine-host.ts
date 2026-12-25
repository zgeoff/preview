import {
  createDockerMachineHost,
  readFreePort,
  spawnProcess,
} from '@stickybeak/machine-host-docker';
import type { MachineHost } from '@stickybeak/previews';
import { readOptionalText, toSettledResult } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { DockerConfig, ServerConfig } from '../types.ts';

export type CreatedMachineHost =
  | { kind: 'ok'; machines: MachineHost }
  | { kind: 'refused'; message: string };

// The machine host that the `machines` section asks for. A refusal names the field to fix.
export async function createMachineHost(
  config: ServerConfig,
  clock: Clock,
): Promise<CreatedMachineHost> {
  const created = await match(config.machines)
    .returnType<Promise<CreatedMachineHost>>()
    .with({ kind: 'docker' }, (docker) => createDockerHost(docker, clock))
    .with({ kind: 'impz' }, () =>
      Promise.resolve({
        kind: 'refused',
        message: [
          "machines.kind: this version doesn't include the impz machine host.",
          'Set machines.kind to docker.',
        ].join('\n'),
      }),
    )
    .exhaustive();

  return created;
}

async function createDockerHost(config: DockerConfig, clock: Clock): Promise<CreatedMachineHost> {
  for (const [name, secret] of Object.entries(config.secrets)) {
    const file = await toSettledResult(readOptionalText(secret.valueFile));

    if (file.status === 'rejected' || file.value === undefined) {
      return {
        kind: 'refused',
        message: `machines.secrets.${name}.valueFile: the server can't read ${secret.valueFile}. Name a file that it can read.`,
      };
    }
  }

  const machines = createDockerMachineHost({
    deployment: config.deployment,
    maxAwake: config.maxAwake,
    secrets: config.secrets,
    spawn: spawnProcess,
    clock,
    readFreePort,
  });

  return { kind: 'ok', machines };
}
