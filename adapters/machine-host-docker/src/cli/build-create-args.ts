import { dataFolder, labels, machineImage, sourceRoot } from '../constants.ts';
import { buildNames } from './build-names.ts';

export interface ContainerSpec {
  readonly deployment: string;
  readonly name: string;
  readonly hostPort: number;
  readonly port: number;
  readonly secrets: readonly string[];
  readonly dataVolume: string;
  readonly sourceVolume: string;
}

export function buildCreateArgs(spec: ContainerSpec): string[] {
  const names = buildNames(spec.deployment, spec.name);

  return [
    'create',
    '--name',
    names.container,
    '--privileged',
    '--label',
    `${labels.deployment}=${spec.deployment}`,
    '--label',
    `${labels.machine}=${spec.name}`,
    '--label',
    `${labels.port}=${spec.port}`,
    '--label',
    `${labels.secrets}=${formatSecretNames(spec.secrets)}`,
    '--publish',
    `127.0.0.1:${spec.hostPort}:${spec.port}`,
    '--mount',
    `type=volume,src=${spec.dataVolume},dst=${dataFolder}`,
    '--mount',
    `type=volume,src=${spec.sourceVolume},dst=${sourceRoot}`,
    machineImage,

    // Named in full, so the image's script adds no TCP listener, which other containers would reach.
    'dockerd',
    '--host=unix:///var/run/docker.sock',
  ];
}

export function formatSecretNames(secrets: readonly string[]): string {
  return JSON.stringify(secrets.toSorted());
}
