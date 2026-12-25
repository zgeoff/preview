import type { MachineHost } from '@stickybeak/previews';
import { createClient } from './client/create-client.ts';
import { ensureMachine } from './machine/ensure-machine.ts';
import { holdMachine } from './machine/hold-machine.ts';
import { listMachines } from './machine/list-machines.ts';
import { removeMachine } from './machine/remove-machine.ts';
import { sleepMachine } from './machine/sleep-machine.ts';
import { runInMachine } from './run/run-in-machine.ts';
import type { ImpzHostContext, ImpzMachineHostOptions } from './types.ts';

// Machines as imps in one impz project.
export function createImpzMachineHost(options: ImpzMachineHostOptions): MachineHost {
  const ctx: ImpzHostContext = {
    options,
    client: createClient(options, options.openSocket),
    retryKeys: new Map(),
    unstopped: new Map(),
  };

  return {
    ensure: (spec) => ensureMachine(ctx, spec),
    list: () => listMachines(ctx),
    sleep: (name) => sleepMachine(ctx, name),
    hold: (name, forMs) => holdMachine(ctx, name, forMs),
    remove: (name) => removeMachine(ctx, name),
    run: (name, command) => runInMachine(ctx, name, command),
  };
}
