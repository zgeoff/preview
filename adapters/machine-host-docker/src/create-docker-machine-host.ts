import type { Machine, MachineHost } from '@stickybeak/previews';
import { isNoSpace } from './cli/is-no-space.ts';
import { withTimeLimit } from './cli/with-time-limit.ts';
import { answerLimitMs } from './constants.ts';
import { createHostState } from './core/create-host-state.ts';
import type { HostState } from './core/create-host-state.ts';
import { DockerError } from './docker-error.ts';
import { createImageLoader } from './machine/create-image-loader.ts';
import type { LoadImage } from './machine/create-image-loader.ts';
import { readResources } from './machine/read-resources.ts';
import type { Resources } from './machine/read-resources.ts';
import { removeContainer } from './machine/remove-container.ts';
import { removeVolume } from './machine/remove-volume.ts';
import { startMachine } from './machine/start-machine.ts';
import { stopContainer } from './machine/stop-container.ts';
import { readSecretValues } from './run/read-secret-values.ts';
import { startCommand } from './run/start-command.ts';
import type { MachineHostContext } from './types.ts';

export type DockerMachineHostOptions = MachineHostContext;

interface Host {
  readonly ctx: MachineHostContext;
  readonly state: HostState;
  readonly loadImage: LoadImage;
}

// Machines as privileged containers on this computer, each with a Docker daemon of its own.
export function createDockerMachineHost(options: DockerMachineHostOptions): MachineHost {
  const host: Host = {
    ctx: options,
    state: createHostState(),
    loadImage: createImageLoader(options),
  };

  return {
    ensure: (spec) => ensureMachine(host, spec),
    list: () => listMachines(host),
    sleep: (name) => sleepMachine(host, name),

    // Docker puts no container to sleep by itself
    hold: async () => {},
    remove: (name) => removeMachine(host, name),
    run: (name, command) => runInMachine(host, name, command),
  };
}

async function ensureMachine(
  host: Host,
  spec: Parameters<MachineHost['ensure']>[0],
): ReturnType<MachineHost['ensure']> {
  let isSent = false;

  try {
    return await withTimeLimit(host.ctx.clock, answerLimitMs, async (signal) => {
      // before the machine's lock, so a call that waits for a slow pull holds up no later one
      await host.loadImage(signal, () => {
        isSent = true;
      });

      const started = await host.state.withMachine(spec.name, async () => {
        const result = await startMachine(
          {
            ctx: host.ctx,
            state: host.state,
            signal,
            markSent: () => {
              isSent = true;
            },
          },
          spec,
        );

        return result;
      });

      if (started.kind === 'no-room') {
        return started;
      }

      const machine = buildMachine(spec.name, 'awake', started.hostPort);

      return { kind: 'awake' as const, machine };
    });
  } catch (error) {
    if (error instanceof DockerError && isNoSpace(`${error.message}\n${error.stderr}`)) {
      return { kind: 'no-room', of: 'disk' };
    }

    // a call that changes something went out, and no answer came
    if (isSent && !(error instanceof DockerError)) {
      return { kind: 'unknown' };
    }

    throw error;
  }
}

function buildMachine(name: string, state: Machine['state'], hostPort: number): Machine {
  return { name, state, url: `http://${name}.localhost:${hostPort}`, lastRequestAt: null };
}

async function listMachines(host: Host): Promise<Machine[]> {
  const resources = await withTimeLimit(host.ctx.clock, answerLimitMs, async (signal) => {
    const read = await readResources(host.ctx, signal);

    return read;
  });

  return collectMachines(resources);
}

// A machine is its data volume, so one whose container is gone is still listed, and can be removed.
function collectMachines(resources: Resources): Machine[] {
  return resources.volumes.flatMap((volume) => {
    if (volume.role !== 'data' || volume.hostPort === null) {
      return [];
    }

    const isRunning = resources.containers.some(
      (container) => container.machine === volume.machine && container.isRunning,
    );

    const state = isRunning ? 'awake' : 'asleep';

    return [buildMachine(volume.machine, state, volume.hostPort)];
  });
}

async function sleepMachine(host: Host, name: string): Promise<{ kind: 'asleep' }> {
  await withTimeLimit(host.ctx.clock, answerLimitMs, async (signal) => {
    await host.state.withMachine(name, async () => {
      const resources = await readResources(host.ctx, signal, name);

      for (const container of resources.containers) {
        const isStopped = container.status === 'exited' || container.status === 'created';

        // a start that got no answer may still land, and the stop settles it
        if (!isStopped || host.state.unanswered.has(container.id)) {
          await stopContainer(host.ctx, host.state, signal, container.id);
        }
      }
    });
  });

  return { kind: 'asleep' };
}

async function removeMachine(host: Host, name: string): Promise<void> {
  await withTimeLimit(host.ctx.clock, answerLimitMs, async (signal) => {
    await host.state.withMachine(name, async () => {
      const resources = await readResources(host.ctx, signal, name);

      for (const container of resources.containers) {
        await removeContainer(host.ctx, host.state, signal, container.id);
      }

      // the data volume last, because it is what lists the machine while anything of it is left
      const volumes = resources.volumes.toSorted((left, right) =>
        right.role.localeCompare(left.role),
      );

      for (const volume of volumes) {
        await removeVolume(host.ctx, host.state, signal, volume.name);
      }
    });
  });
}

async function runInMachine(
  host: Host,
  name: string,
  command: Parameters<MachineHost['run']>[1],
): ReturnType<MachineHost['run']> {
  const target = await withTimeLimit(host.ctx.clock, answerLimitMs, async (signal) => {
    const read = await readRunStart(host, signal, name, command);

    return read;
  });

  if (target.kind === 'not-found') {
    return target;
  }

  if (target.kind === 'stopped') {
    return buildStoppedCommand();
  }

  // a caller may have stopped while the machine woke, and a signal that already fired tells no one
  if (command.signal?.aborted === true) {
    return buildStoppedCommand();
  }

  return startCommand({
    ctx: host.ctx,
    state: host.state,
    containerID: target.id,
    startedAt: target.startedAt,
    command,
    secrets: target.secrets,
  });
}

type RunStart =
  | { kind: 'ready'; id: string; startedAt: string; secrets: Readonly<Record<string, string>> }
  | { kind: 'stopped' }
  | { kind: 'not-found' };

// Everything a command needs before it starts, all within one time limit.
async function readRunStart(
  host: Host,
  signal: AbortSignal,
  name: string,
  command: Parameters<MachineHost['run']>[1],
): Promise<RunStart> {
  // before the image, so a machine that isn't there reads so while no registry answers
  const hasMachine = await host.state.withMachine(name, async () => {
    const resources = await readResources(host.ctx, signal, name);

    return resources.volumes.some((volume) => volume.role === 'data');
  });

  if (!hasMachine) {
    return { kind: 'not-found' };
  }

  await host.loadImage(signal);

  const target = await host.state.withMachine(name, async () => {
    const read = await readRunTarget(host, signal, name, command.signal?.aborted === true);

    return read;
  });

  if (target.kind !== 'ready') {
    return target;
  }

  const secrets = await readSecretValues(host.ctx.secrets, target.secrets);

  return { ...target, secrets };
}

type RunTarget =
  | { kind: 'ready'; id: string; startedAt: string; secrets: readonly string[] }
  | { kind: 'stopped' }
  | { kind: 'not-found' };

// The running container to run a command in, started with its last spec when it sleeps.
async function readRunTarget(
  host: Host,
  signal: AbortSignal,
  name: string,
  isAborted: boolean,
): Promise<RunTarget> {
  const resources = await readResources(host.ctx, signal, name);

  if (!resources.volumes.some((volume) => volume.role === 'data')) {
    return { kind: 'not-found' };
  }

  if (isAborted) {
    return { kind: 'stopped' };
  }

  const [last] = resources.containers;

  if (last === undefined) {
    throw new DockerError(`the machine ${name} has no container until it is ensured again`);
  }

  const started = await startMachine(
    { ctx: host.ctx, state: host.state, signal, markSent: () => {} },
    { name, port: last.port, secrets: last.secrets },
  );

  if (started.kind === 'no-room') {
    throw new DockerError(`no room to wake the machine ${name}`);
  }

  return { kind: 'ready', id: started.id, startedAt: started.startedAt, secrets: last.secrets };
}

function buildStoppedCommand(): Awaited<ReturnType<MachineHost['run']>> {
  const output = new ReadableStream<never>({
    start: (controller) => {
      controller.close();
    },
  });

  return { kind: 'started', output, exitCode: Promise.resolve(null) };
}
