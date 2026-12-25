import { test } from 'bun:test';
import { createFakeMachineHost } from './create-fake-machine-host.ts';
import { machineHostContract } from './machine-host-contract.ts';

test.each(machineHostContract)('it %s', async (_name, check) => {
  await check(() =>
    Promise.resolve({
      machines: createFakeMachineHost(),
      spec: { name: 'greenhouse-k3f9x2', port: 8080, secrets: [] },
    }),
  );
});
