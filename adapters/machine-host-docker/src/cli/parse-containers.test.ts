import { expect, test } from 'bun:test';
import { parseContainers } from './parse-containers.ts';

test('it reads the state and the spec of each container', () => {
  const containers = parseContainers(
    JSON.stringify([
      {
        Id: 'abc',
        State: { Status: 'exited', StartedAt: '2026-01-05T09:00:00Z' },
        Config: {
          Labels: {
            'stickybeak.machine': 'kiln-p00002',
            'stickybeak.port': '8080',
            'stickybeak.secrets': '["mail"]',
          },
        },
      },
    ]),
  );

  expect(containers).toStrictEqual([
    {
      id: 'abc',
      machine: 'kiln-p00002',
      isRunning: false,
      status: 'exited',
      startedAt: '2026-01-05T09:00:00Z',
      port: 8080,
      secrets: ['mail'],
    },
  ]);
});
