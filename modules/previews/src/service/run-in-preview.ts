import { outputLimitBytes, runLimitMs } from '../constants.ts';
import type { PreviewsContext } from '../core/create-context.ts';
import { createDeadline } from '../core/create-deadline.ts';
import { formatErrorName } from '../format-error-name.ts';
import { buildComposeCommand, runMachineCommand } from '../machine/run-compose.ts';
import type { CommandResult, OutputChunk } from '../types.ts';
import { openService } from './open-service.ts';
import type { ServiceTarget } from './open-service.ts';

export interface Run {
  readonly previewID: string;
  readonly service: string;
  readonly argv: readonly string[];
}

// Aborting the signal stops the command.
export async function runInPreview(
  ctx: PreviewsContext,
  input: Run,
  signal?: AbortSignal,
): Promise<CommandResult> {
  const opened = await openService(ctx, input.previewID, input.service);

  if (opened.kind !== 'ok') {
    return opened;
  }

  try {
    return await runServiceCommand(ctx, opened.target, input, signal);
  } finally {
    opened.target.release();

    await ctx.store.update(input.previewID, { lastUsedAtMs: ctx.clock.now() });
  }
}

interface Kept {
  readonly chunks: Uint8Array[];
  size: number;
}

async function runServiceCommand(
  ctx: PreviewsContext,
  target: ServiceTarget,
  input: Run,
  signal: AbortSignal | undefined,
): Promise<CommandResult> {
  const deadline = createDeadline(ctx.clock, runLimitMs, signal);

  const kept: Record<OutputChunk['stream'], Kept> = {
    stdout: { chunks: [], size: 0 },
    stderr: { chunks: [], size: 0 },
  };

  let isTruncated = false;

  try {
    const command = buildComposeCommand({
      args: ['exec', '--no-TTY', input.service, ...input.argv],
      url: target.machine.url,
      commit: target.commit,
      signal: deadline.signal,
    });

    const exitCode = await runMachineCommand(
      ctx.machines,
      target.record.machineName,
      command,
      (chunk) => {
        const stream = kept[chunk.stream];
        const room = outputLimitBytes - stream.size;

        isTruncated ||= chunk.bytes.length > room;

        if (room > 0) {
          const part = chunk.bytes.slice(0, room);

          stream.chunks.push(part);

          stream.size += part.length;
        }
      },
    );

    if (exitCode === null || deadline.isExpired()) {
      return { kind: 'run-interrupted' };
    }

    return {
      kind: 'ok',
      result: {
        exitCode,
        stdout: formatOutput(kept.stdout),
        stderr: formatOutput(kept.stderr),
        isTruncated,
      },
    };
  } catch (error) {
    ctx.log(`command in ${target.record.id} was interrupted: ${formatErrorName(error)}`);

    return { kind: 'run-interrupted' };
  } finally {
    deadline.cancel();
  }
}

function formatOutput(kept: Kept): string {
  const decoder = new TextDecoder();

  const parts = kept.chunks.map((chunk) => decoder.decode(chunk, { stream: true }));

  return parts.join('') + decoder.decode();
}
