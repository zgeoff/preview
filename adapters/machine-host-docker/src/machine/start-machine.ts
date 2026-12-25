import { buildCreateArgs, formatSecretNames } from '../cli/build-create-args.ts';
import { buildNames } from '../cli/build-names.ts';
import { isPortTaken } from '../cli/is-port-taken.ts';
import type { Container } from '../cli/parse-containers.ts';
import { runDockerChecked } from '../cli/run-docker.ts';
import { portAttempts } from '../constants.ts';
import type { HostState } from '../core/create-host-state.ts';
import { DockerError } from '../docker-error.ts';
import type { MachineHostContext } from '../types.ts';
import { createVolume } from './create-volume.ts';
import { readResources } from './read-resources.ts';
import type { Resources } from './read-resources.ts';
import { readTakenPorts } from './read-taken-ports.ts';
import { removeContainer } from './remove-container.ts';
import { removeVolume } from './remove-volume.ts';
import { stopContainer } from './stop-container.ts';
import { waitForDaemon } from './wait-for-daemon.ts';

export interface Wanted {
  readonly name: string;
  readonly port: number;
  readonly secrets: readonly string[];
}

export interface Start {
  readonly ctx: MachineHostContext;
  readonly state: HostState;
  readonly signal: AbortSignal;

  // Called before the first call that changes anything.
  readonly markSent: () => void;
}

export type StartResult =
  | { kind: 'awake'; id: string; startedAt: string; hostPort: number }
  | { kind: 'no-room'; of: 'memory' };

// Makes the machine when it is missing, replaces its container when the spec changed, and starts it
// when it isn't running. The caller holds the machine's lock.
export async function startMachine(start: Start, wanted: Wanted): Promise<StartResult> {
  const resources = await readResources(start.ctx, start.signal, wanted.name);

  const current = pickUsable(start.state, resources, wanted);

  if (current?.isRunning === true) {
    await waitForDaemon(start.ctx, start.signal, current.id);

    return buildAwake(current, readHostPort(resources));
  }

  const isAdmitted = await start.state.withAdmission('admission', async () => {
    const admitted = await takeSlot(start, wanted.name);

    return admitted;
  });

  if (!isAdmitted) {
    return { kind: 'no-room', of: 'memory' };
  }

  try {
    return await bringUp(start, wanted, resources);
  } finally {
    start.state.starting.delete(wanted.name);
  }
}

// The container that fits the spec and that no earlier stop or removal may still reach.
function pickUsable(state: HostState, resources: Resources, wanted: Wanted): Container | undefined {
  return resources.containers.find(
    (container) =>
      !state.doomed.has(container.id) &&
      container.port === wanted.port &&
      formatSecretNames(container.secrets) === formatSecretNames(wanted.secrets),
  );
}

function buildAwake(container: Container, hostPort: number | null): StartResult {
  if (hostPort === null) {
    throw new DockerError(`the machine ${container.machine} has no data volume`);
  }

  return { kind: 'awake', id: container.id, startedAt: container.startedAt, hostPort };
}

function readHostPort(resources: Resources): number | null {
  return resources.volumes.find((volume) => volume.role === 'data')?.hostPort ?? null;
}

async function takeSlot(start: Start, name: string): Promise<boolean> {
  const resources = await readResources(start.ctx, start.signal);

  const awake = new Set([
    ...start.state.starting,
    ...resources.containers
      .filter((container) => container.isRunning)
      .map((container) => container.machine),
  ]);

  awake.delete(name);

  if (awake.size >= start.ctx.maxAwake) {
    return false;
  }

  start.state.starting.add(name);

  return true;
}

async function bringUp(start: Start, wanted: Wanted, resources: Resources): Promise<StartResult> {
  const ctx = start.ctx;
  const known = readHostPort(resources);
  const usable = pickUsable(start.state, resources, wanted);

  start.markSent();

  for (const container of resources.containers) {
    if (container.id !== usable?.id) {
      // stopped first, so a database in the machine closes its files
      if (container.isRunning) {
        await stopContainer(ctx, start.state, start.signal, container.id);
      }

      await removeContainer(ctx, start.state, start.signal, container.id);
    }
  }

  if (usable !== undefined) {
    const command = usable.status === 'paused' ? 'unpause' : 'start';

    await runDockerChecked(ctx.spawn, { args: [command, usable.id], signal: start.signal });

    return finishStart(start, usable.id, readHostPort(resources));
  }

  if (known !== null) {
    await createVolume(ctx, start.signal, { name: wanted.name, role: 'source' });

    const id = await createContainer(start, wanted, known);

    await runDockerChecked(ctx.spawn, { args: ['start', id], signal: start.signal });

    return finishStart(start, id, known);
  }

  return createNewMachine(start, wanted);
}

async function finishStart(
  start: Start,
  id: string,
  hostPort: number | null,
): Promise<StartResult> {
  await waitForDaemon(start.ctx, start.signal, id);

  const resources = await readResources(start.ctx, start.signal);

  const container = resources.containers.find((candidate) => candidate.id === id);

  if (container === undefined) {
    throw new DockerError('the machine went away while it started');
  }

  return buildAwake(container, hostPort);
}

async function createContainer(start: Start, wanted: Wanted, hostPort: number): Promise<string> {
  const args = buildCreateArgs({ ...wanted, deployment: start.ctx.deployment, hostPort });

  const output = await runDockerChecked(start.ctx.spawn, { args, signal: start.signal });

  return output.trim();
}

// A new machine takes a free port, and picks again when something else takes it first. No URL has
// gone out yet, so the port can still change.
async function createNewMachine(start: Start, wanted: Wanted): Promise<StartResult> {
  const ctx = start.ctx;

  for (let attempt = 1; ; attempt += 1) {
    const hostPort = await start.state.withAdmission('port', async () => {
      const taken = await readTakenPorts(ctx, start.signal);
      const port = await ctx.readFreePort(taken);

      await createVolume(ctx, start.signal, { name: wanted.name, role: 'data', hostPort: port });

      return port;
    });

    await createVolume(ctx, start.signal, { name: wanted.name, role: 'source' });

    const id = await createContainer(start, wanted, hostPort);

    try {
      await runDockerChecked(ctx.spawn, { args: ['start', id], signal: start.signal });
    } catch (error) {
      if (!(error instanceof DockerError && isPortTaken(error.stderr)) || attempt >= portAttempts) {
        throw error;
      }

      const names = buildNames(ctx.deployment, wanted.name);

      await removeContainer(ctx, start.state, start.signal, id);
      await removeVolume(ctx, start.signal, names.dataVolume);

      continue;
    }

    return finishStart(start, id, hostPort);
  }
}
