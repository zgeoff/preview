import type { MachineCommand, RunningCommand } from '@stickybeak/previews';
import { ignoreRejection } from '@zgeoff/std';
import { parseContainers } from '../cli/parse-containers.ts';
import { runDocker, runDockerChecked } from '../cli/run-docker.ts';
import { withTimeLimit } from '../cli/with-time-limit.ts';
import { stopCommandLimitMs } from '../constants.ts';
import type { HostState } from '../core/create-host-state.ts';
import type { MachineHostContext, RunningProcess } from '../types.ts';
import { buildExecArgs, buildRecordArgs, buildStopArgs } from './build-exec-args.ts';
import { createOutput } from './create-output.ts';
import { writeInput } from './write-input.ts';

export interface CommandStart {
  readonly ctx: MachineHostContext;
  readonly state: HostState;
  readonly containerID: string;

  // When the container last started, which tells a restart apart.
  readonly startedAt: string;
  readonly command: MachineCommand;
  readonly secrets: Readonly<Record<string, string>>;
}

export function startCommand(start: CommandStart): RunningCommand {
  const ctx = start.ctx;
  const command = start.command;
  const env = { ...start.secrets, ...command.env };
  const runID = crypto.randomUUID();

  const child = ctx.spawn({
    argv: [
      'docker',
      ...buildExecArgs({
        containerID: start.containerID,
        runID,
        argv: command.argv,
        variables: Object.keys(env),
        hasStdin: command.stdin !== undefined,
      }),
    ],
    env,
    hasStdin: command.stdin !== undefined,
  });

  let stopping: Promise<void> | null = null;

  const stop = () => {
    stopping ??= stopCommand(start, runID, child);

    return stopping;
  };

  const handleAbort = () => {
    ignoreRejection(stop(), 'the exit code waits for the stop');
  };

  command.signal?.addEventListener('abort', handleAbort, { once: true });

  const input =
    command.stdin === undefined || child.stdin === null
      ? Promise.resolve(null)
      : writeInput({ source: command.stdin, input: child.stdin, ended: child.exited, stop });

  const readExitCode = async (): Promise<number | null> => {
    const code = await child.exited;
    const failed = await input;

    command.signal?.removeEventListener('abort', handleAbort);

    // a stopped command ends only once its processes in the machine are gone
    if (stopping !== null) {
      await stopping;

      return null;
    }

    // the local `docker exec` ended on its own, and the command may still run in the machine
    if (code === null) {
      await stop();

      return null;
    }

    if (failed !== null) {
      return null;
    }

    return readRecordedExitCode(start, runID, stop);
  };

  return {
    kind: 'started',
    output: createOutput({ stdout: child.stdout, stderr: child.stderr, input }),
    exitCode: readExitCode(),
  };
}

// Kills the command's processes in the machine, and then the local `docker exec`.
async function stopCommand(
  start: CommandStart,
  runID: string,
  child: RunningProcess,
): Promise<void> {
  let isStopped = false;

  try {
    const result = await withTimeLimit(start.ctx.clock, stopCommandLimitMs, async (signal) => {
      const ran = await runDocker(start.ctx.spawn, {
        args: buildStopArgs(start.containerID, runID),
        signal,
      });

      return ran;
    });

    isStopped = result.exitCode === 0;
  } catch {
    isStopped = false;
  }

  // the command may still run, so the machine gets a new container before anything more
  if (!isStopped) {
    start.state.doomed.add(start.containerID);
  }

  child.kill();
}

// The code that the command left in its machine, because `docker exec` also exits, even with 0, when
// it loses its connection to a command that still runs. Null when the machine or Docker went away
// under the command, or the command left no code and was stopped.
async function readRecordedExitCode(
  start: CommandStart,
  runID: string,
  stop: () => Promise<void>,
): Promise<number | null> {
  // a sleep or a removal that is under way may be what ended it
  const isGoingAway = start.state.doomed.has(start.containerID);

  try {
    const read = await withTimeLimit(start.ctx.clock, stopCommandLimitMs, async (signal) => {
      const inspected = await runDockerChecked(start.ctx.spawn, {
        args: ['container', 'inspect', start.containerID],
        signal,
      });

      const [container] = parseContainers(inspected);
      const isSame = container?.isRunning === true && container.startedAt === start.startedAt;

      if (!isSame || isGoingAway) {
        return { exitCode: null };
      }

      const record = await runDockerChecked(start.ctx.spawn, {
        args: buildRecordArgs(start.containerID, runID),
        signal,
      });

      return record === '' ? null : { exitCode: Number(record) };
    });

    if (read !== null) {
      return read.exitCode;
    }
  } catch {
    // no answer, as below
  }

  // the command may still run
  await stop();

  return null;
}
