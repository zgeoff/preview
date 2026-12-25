import type { ImpClient } from '@impz/client';
import type { MachineCommand, RunningCommand } from '@stickybeak/previews';
import { ignoreRejection, toSettledResult } from '@zgeoff/std';
import type { ImpzHostContext } from '../types.ts';
import { createOutput } from './create-output.ts';
import { writeInput } from './write-input.ts';
import { writeStop } from './write-stop.ts';

export interface CommandStart {
  readonly ctx: ImpzHostContext;
  readonly name: string;
  readonly runID: string;
  readonly handle: Awaited<ReturnType<ImpClient['openExec']>>;
  readonly command: MachineCommand;
}

// The running command over a command that impz has started.
export function startCommand(start: CommandStart): RunningCommand {
  const command = start.command;
  const handle = start.handle;
  const ended = toSettledResult(handle.exit);
  let stopping: Promise<void> | null = null;
  let isExited = false;

  const stop = () => {
    stopping ??= stopCommand(start);

    return stopping;
  };

  const markExited = async () => {
    const result = await ended;

    isExited = result.status === 'fulfilled';
  };

  const stopIfRunning = async () => {
    if (!isExited) {
      await stop();
    }
  };

  const handleAbort = () => {
    ignoreRejection(stop(), 'the exit code waits for the stop');
  };

  ignoreRejection(markExited(), 'a settled result never rejects');
  command.signal?.addEventListener('abort', handleAbort, { once: true });

  // a signal that already fired tells no one
  if (command.signal?.aborted === true) {
    handleAbort();
  }

  const input =
    command.stdin === undefined
      ? closeInput(handle)
      : writeInput({
          source: command.stdin,
          write: handle.write,
          close: handle.closeStdin,
          ended,
          stop,
        });

  const readExitCode = async (): Promise<number | null> => {
    const exit = await ended;
    const failed = await input;

    command.signal?.removeEventListener('abort', handleAbort);

    // a stopped command ends only once its processes in the machine are gone
    if (stopping !== null) {
      await stopping;

      return null;
    }

    // the connection dropped, and the command may still run in the machine
    if (exit.status === 'rejected') {
      await stop();

      return null;
    }

    return failed === null && exit.value.signal === null ? exit.value.code : null;
  };

  return {
    kind: 'started',
    output: createOutput({
      stdout: handle.stdout,
      stderr: handle.stderr,
      input,
      drop: stopIfRunning,
    }),
    exitCode: readExitCode(),
  };
}

// Kills the command's processes in the machine, and then closes the connection, which alone sends
// only a hangup.
async function stopCommand(start: CommandStart): Promise<void> {
  const isStopped = await writeStop(start.ctx, start.name, start.runID);

  if (!isStopped) {
    const unstopped = start.ctx.unstopped.get(start.name) ?? new Set();

    start.ctx.unstopped.set(start.name, unstopped.add(start.runID));
    start.handle.sendSignal('SIGKILL');
  }

  start.handle.close();
}

async function closeInput(handle: CommandStart['handle']): Promise<null> {
  // a command that has ended needs no end of input
  await toSettledResult(handle.closeStdin());

  return null;
}
