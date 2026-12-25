import { expect, test } from 'bun:test';
import { buildCreateArgs } from './build-create-args.ts';

test('it builds a privileged container on loopback, with both volumes and the labels', () => {
  const args = buildCreateArgs({
    deployment: 'allotment',
    name: 'kiln-p00002',
    hostPort: 21_001,
    port: 8080,
    secrets: ['maps', 'mail'],
    dataVolume: 'stickybeak.allotment.kiln-p00002.data',
    sourceVolume: 'stickybeak.allotment.kiln-p00002.source',
  });

  expect(args).toStrictEqual([
    'create',
    '--name',
    'stickybeak.allotment.kiln-p00002',
    '--privileged',
    '--label',
    'stickybeak.deployment=allotment',
    '--label',
    'stickybeak.machine=kiln-p00002',
    '--label',
    'stickybeak.port=8080',
    '--label',
    'stickybeak.secrets=["mail","maps"]',
    '--publish',
    '127.0.0.1:21001:8080',
    '--mount',
    'type=volume,src=stickybeak.allotment.kiln-p00002.data,dst=/var/lib/docker',
    '--mount',
    'type=volume,src=stickybeak.allotment.kiln-p00002.source,dst=/srv',
    expect.stringMatching(/^docker:[\d.]+-dind@sha256:[\da-f]{64}$/u),
    'dockerd',
    '--host=unix:///var/run/docker.sock',
  ]);
});
