import type { MachineCommand, MachineHost } from '@stickybeak/previews';
import { ignoreRejection } from '@zgeoff/std';
import { isNotFound } from '../client/read-imp.ts';
import { toImpzError } from '../client/to-impz-error.ts';
import { withTimeLimit } from '../client/with-time-limit.ts';
import { answerLimitMs, maxUnreadBytes } from '../constants.ts';
import { ImpzError } from '../impz-error.ts';
import { buildRef } from '../machine/build-ref.ts';
import type { ImpzHostContext } from '../types.ts';
import { buildExecArgv } from './build-exec-argv.ts';
import { startCommand } from './start-command.ts';
import { stopCommand } from './stop-command.ts';
import { writeStop } from './write-stop.ts';

export async function runInMachine(
  ctx: ImpzHostContext,
  name: string,
  command: MachineCommand,
): ReturnType<MachineHost['run']> {
  const runID = ctx.options.createID();

  try {
    const opened = await withTimeLimit(ctx.options.clock, answerLimitMs, async (signal) => {
      const result = await openCommand({ ctx, name, runID, command, signal });

      return result;
    });

    return opened.kind === 'stopped'
      ? createStoppedCommand(opened.stopping)
      : startCommand({ ctx, name, runID, handle: opened.handle, command });
  } catch (error) {
    // the caller's abort ends a call to impz, and nothing was started
    if (command.signal?.aborted === true) {
      return createStoppedCommand(Promise.resolve());
    }

    if (isNotFound(error)) {
      return { kind: 'not-found' };
    }

    throw toImpzError(error, ctx.options.token);
  }
}

interface CommandOpen {
  readonly ctx: ImpzHostContext;
  readonly name: string;
  readonly runID: string;
  readonly command: MachineCommand;
  readonly signal: AbortSignal;
}

type OpenedCommand =
  | { kind: 'started'; handle: Awaited<ReturnType<ImpzHostContext['client']['openExec']>> }
  | { kind: 'stopped'; stopping: Promise<void> };

async function openCommand(open: CommandOpen): Promise<OpenedCommand> {
  const caller = open.command.signal;

  // The caller's abort ends the wait for the start at once. It no longer reaches the client after
  // that, where it would close the connection ahead of the stop.
  const left = new AbortController();

  const leave = () => {
    left.abort();
  };

  caller?.addEventListener('abort', leave, { once: true });

  try {
    const opened = await sendCommand(open, AbortSignal.any([open.signal, left.signal]));

    return opened;
  } finally {
    caller?.removeEventListener('abort', leave);
  }
}

async function sendCommand(open: CommandOpen, signal: AbortSignal): Promise<OpenedCommand> {
  const ctx = open.ctx;
  const ref = buildRef(ctx.options.project, open.name);

  const grants = await ctx.client.grants.listNames({ name: ref }, { signal });

  await writeLeftStops(ctx, open.name);

  if (open.command.signal?.aborted === true) {
    return { kind: 'stopped', stopping: Promise.resolve() };
  }

  const handle = await ctx.client.openExec(ref, buildExecArgv(open.runID, open.command.argv), {
    ...(open.command.env !== undefined && { env: open.command.env }),

    // a command that needs a secret never starts without the broker's variables
    ...(grants.length > 0 && { require: ['broker'] as const }),
    maxUnreadBytes,
    signal,
  });

  try {
    await handle.started;
  } catch (error) {
    // the command may have reached the machine, so it stops as a started one does
    const stopping = stopCommand({ ctx, name: open.name, runID: open.runID, handle });

    if (hasCallerLeft(open.command)) {
      return { kind: 'stopped', stopping };
    }

    ignoreRejection(stopping, 'the record of unstopped commands covers a stop that fails');
    throw error;
  }

  return { kind: 'started', handle };
}

// Stops what no stop reached before, so this command never meets it.
async function writeLeftStops(ctx: ImpzHostContext, name: string): Promise<void> {
  const left = ctx.unstopped.get(name) ?? new Set();

  for (const runID of left) {
    const isStopped = await writeStop(ctx, name, runID);

    if (!isStopped) {
      throw new ImpzError(`an earlier command in ${name} may still run, and impz can't stop it`);
    }

    left.delete(runID);
  }
}

// Read again after each wait, because the caller may abort during it.
function hasCallerLeft(command: MachineCommand): boolean {
  return command.signal?.aborted === true;
}

// A stopped command ends only once its processes in the machine are gone.
function createStoppedCommand(stopping: Promise<void>): Awaited<ReturnType<MachineHost['run']>> {
  const readExitCode = async (): Promise<null> => {
    await stopping;

    return null;
  };

  const output = new ReadableStream<never>({
    start: (controller) => {
      controller.close();
    },
  });

  return { kind: 'started', output, exitCode: readExitCode() };
}
