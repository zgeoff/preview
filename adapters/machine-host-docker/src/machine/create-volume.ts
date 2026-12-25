import { buildNames } from '../cli/build-names.ts';
import { runDockerChecked } from '../cli/run-docker.ts';
import { labels } from '../constants.ts';
import type { MachineHostContext } from '../types.ts';

export interface NewVolume {
  readonly name: string;
  readonly role: 'data' | 'source';
  readonly hostPort?: number;
}

export async function createVolume(
  ctx: MachineHostContext,
  signal: AbortSignal,
  volume: NewVolume,
): Promise<void> {
  const names = buildNames(ctx.deployment, volume.name);

  const own = [
    `${labels.deployment}=${ctx.deployment}`,
    `${labels.machine}=${volume.name}`,
    `${labels.volume}=${volume.role}`,
    ...(volume.hostPort === undefined ? [] : [`${labels.hostPort}=${volume.hostPort}`]),
  ];

  await runDockerChecked(ctx.spawn, {
    args: [
      'volume',
      'create',
      ...own.flatMap((label) => ['--label', label]),
      volume.role === 'data' ? names.dataVolume : names.sourceVolume,
    ],
    signal,
  });
}
