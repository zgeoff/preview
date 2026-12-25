import { expect, test } from 'bun:test';
import { parseVolumes } from './parse-volumes.ts';

test('it reads the machine, the role and the host port from the labels', () => {
  const volumes = parseVolumes(
    JSON.stringify([
      {
        Name: 'seeds',
        Labels: {
          'stickybeak.deployment': 'allotment',
          'stickybeak.machine': 'kiln-p00002',
          'stickybeak.volume': 'data',
          'stickybeak.host-port': '21001',
        },
      },
      { Name: 'soil', Labels: null },
    ]),
  );

  expect(volumes).toStrictEqual([
    {
      name: 'seeds',
      deployment: 'allotment',
      machine: 'kiln-p00002',
      role: 'data',
      hostPort: 21_001,
    },
    { name: 'soil', deployment: '', machine: '', role: '', hostPort: null },
  ]);
});
