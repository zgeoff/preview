import { buildNames } from '../cli/build-names.ts';
import { parseVolumes } from '../cli/parse-volumes.ts';
import { pickVolumeName } from '../cli/pick-volume-name.ts';
import { runDockerChecked } from '../cli/run-docker.ts';
import { labels } from '../constants.ts';
import type { HostState } from '../core/create-host-state.ts';
import { DockerError } from '../docker-error.ts';
import type { MachineHostContext } from '../types.ts';

export interface NewVolume {
  readonly name: string;
  readonly role: 'data' | 'source';
  readonly hostPort?: number;
}

// Makes one of a machine's volumes, and returns the volume's name.
export async function createVolume(
  ctx: MachineHostContext,
  state: HostState,
  signal: AbortSignal,
  volume: NewVolume,
): Promise<string> {
  const names = buildNames(ctx.deployment, volume.name);
  const usual = volume.role === 'data' ? names.dataVolume : names.sourceVolume;
  const name = pickVolumeName(usual, state.doomed);

  const own = [
    `${labels.deployment}=${ctx.deployment}`,
    `${labels.machine}=${volume.name}`,
    `${labels.volume}=${volume.role}`,
    ...(volume.hostPort === undefined ? [] : [`${labels.hostPort}=${volume.hostPort}`]),
  ];

  await runDockerChecked(ctx.spawn, {
    args: ['volume', 'create', ...own.flatMap((label) => ['--label', label]), name],
    signal,
  });

  // Docker answers with a volume that has the name already, whoever made it
  const inspected = await runDockerChecked(ctx.spawn, {
    args: ['volume', 'inspect', name],
    signal,
  });

  const [made] = parseVolumes(inspected);

  const isOwn =
    made?.deployment === ctx.deployment &&
    made.machine === volume.name &&
    made.role === volume.role;

  if (!isOwn) {
    throw new DockerError(`the volume ${name} belongs to something else`);
  }

  return name;
}
