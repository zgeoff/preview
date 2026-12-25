import type { MachineCommand, MachineHost } from '@stickybeak/previews';
import { isNotFound } from '../client/read-imp.ts';
import { toImpzError } from '../client/to-impz-error.ts';
import { withTimeLimit } from '../client/with-time-limit.ts';
import { answerLimitMs, maxUnreadBytes } from '../constants.ts';
import { ImpzError } from '../impz-error.ts';
import { buildRef } from '../machine/build-ref.ts';
import type { ImpzHostContext } from '../types.ts';
import { buildExecArgv } from './build-exec-argv.ts';
import { startCommand } from './start-command.ts';
import { writeStop } from './write-stop.ts';

export async function runInMachine(
  ctx: ImpzHostContext,
  name: string,
  command: MachineCommand,
): ReturnType<MachineHost['run']> {
  const runID = ctx.options.createID();

  try {
    const handle = await withTimeLimit(ctx.options.clock, answerLimitMs, async (signal) => {
      const opened = await openCommand({ ctx, name, runID, command, signal });

      return opened;
    });

    return handle === null
      ? buildStoppedCommand()
      : startCommand({ ctx, name, runID, handle, command });
  } catch (error) {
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

// The started command, or null when the caller stopped it first.
async function openCommand(open: CommandOpen) {
  const ctx = open.ctx;
  const ref = buildRef(ctx.options.project, open.name);

  const grants = await ctx.client.grants.listNames({ name: ref }, { signal: open.signal });

  await writeLeftStops(ctx, open.name);

  if (open.command.signal?.aborted === true) {
    return null;
  }

  const handle = await ctx.client.openExec(ref, buildExecArgv(open.runID, open.command.argv), {
    ...(open.command.env !== undefined && { env: open.command.env }),

    // a command that needs a secret never starts without the broker's variables
    ...(grants.length > 0 && { require: ['broker'] as const }),
    maxUnreadBytes,
    signal: open.signal,
  });

  await handle.started;

  return handle;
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

function buildStoppedCommand(): Awaited<ReturnType<MachineHost['run']>> {
  const output = new ReadableStream<never>({
    start: (controller) => {
      controller.close();
    },
  });

  return { kind: 'started', output, exitCode: Promise.resolve(null) };
}
