import type { Fetch } from '@stickybeak/code-host-github';
import {
  createDockerMachineHost,
  readFreePort,
  spawnProcess,
} from '@stickybeak/machine-host-docker';
import { checkImpzHost, createImpzMachineHost } from '@stickybeak/machine-host-impz';
import type { OpenSocket } from '@stickybeak/machine-host-impz';
import type { MachineHost } from '@stickybeak/previews';
import { readOptionalText, toSettledResult } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { DockerConfig, ImpzConfig, ServerConfig } from '../types.ts';

export type CreatedMachineHost =
  | { kind: 'ok'; machines: MachineHost }
  | { kind: 'refused'; message: string };

export interface MachineHostDependencies {
  readonly clock: Clock;

  // The impz adapter's way out, for its calls and for the commands it runs.
  readonly fetch: Fetch;
  readonly openSocket: OpenSocket;

  // The impz adapter's ID source.
  readonly createID: () => string;
}

// The machine host that the `machines` section asks for. A refusal names the field to fix.
export async function createMachineHost(
  config: ServerConfig,
  dependencies: MachineHostDependencies,
): Promise<CreatedMachineHost> {
  const created = await match(config.machines)
    .returnType<Promise<CreatedMachineHost>>()
    .with({ kind: 'docker' }, (docker) => createDockerHost(docker, dependencies.clock))
    .with({ kind: 'impz' }, (impz) => createImpzHost(impz, dependencies))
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

async function createImpzHost(
  config: ImpzConfig,
  dependencies: MachineHostDependencies,
): Promise<CreatedMachineHost> {
  const file = await toSettledResult(readOptionalText(config.tokenFile));

  if (file.status === 'rejected' || file.value === undefined) {
    return {
      kind: 'refused',
      message: `machines.tokenFile: the server can't read ${config.tokenFile}. Name a file that it can read.`,
    };
  }

  const token = file.value.trim();

  if (token === '') {
    return {
      kind: 'refused',
      message: `machines.tokenFile: there is no token at ${config.tokenFile}. Write an impz token there.`,
    };
  }

  const connection = {
    url: config.url,
    token,
    fetch: dependencies.fetch,
    clock: dependencies.clock,
  };

  const checked = await checkImpzHost(connection);

  return match(checked)
    .returnType<CreatedMachineHost>()
    .with({ kind: 'ok' }, () => ({
      kind: 'ok',
      machines: createImpzMachineHost({
        ...connection,
        openSocket: dependencies.openSocket,
        createID: dependencies.createID,
        project: config.project,
        image: config.image,
        memoryMiB: config.memoryMiB,
        maxMemoryMiB: config.maxMemoryMiB,
        secrets: config.secrets,
      }),
    }))
    .with({ kind: 'unauthorized' }, () => ({
      kind: 'refused',
      message: `machines.tokenFile: impz answered 401 to the token in ${config.tokenFile}. Make a new token and write it there.`,
    }))
    .with({ kind: 'no-https' }, () => ({
      kind: 'refused',
      message: `machines.url: the impz host at ${config.url} has no HTTPS domain, so a preview's link would not work as a secure context. Set up HTTPS on that host.`,
    }))
    .with({ kind: 'no-egress' }, () => ({
      kind: 'refused',
      message: `machines.url: the impz host at ${config.url} can't enforce an egress policy, so it would refuse every preview. Fix the host's firewall, until \`impz info\` reports the egress policies enforced.`,
    }))
    .with({ kind: 'missing-features' }, (missing) => ({
      kind: 'refused',
      message: `machines.url: the impz host at ${config.url} lacks ${missing.features.join(', ')}. Upgrade it to impz 9 or later.`,
    }))
    .with({ kind: 'failed' }, (failed) => ({
      kind: 'refused',
      message: `machines.url: the server can't use the impz host at ${config.url}: ${failed.message}. Check that the URL is the host's API and that this computer reaches it.`,
    }))
    .exhaustive();
}
