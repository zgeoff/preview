import type { LogLine } from '@stickybeak/contract';
import { followCheckMs } from '../constants.ts';
import type { PreviewsContext } from '../core/create-context.ts';
import { buildComposeCommand } from '../machine/run-compose.ts';
import { createLineSplitter } from './create-line-splitter.ts';
import type { ServiceTarget } from './open-service.ts';
import { parseLogLine } from './parse-log-line.ts';

export interface ServiceLog {
  readonly target: ServiceTarget;
  readonly service: string;
  readonly tail: number;
  readonly follow: boolean;
  readonly signal: AbortSignal | undefined;
}

// A followed log ends when the machine sleeps or the preview ends. The preview counts as in use
// from the first read until the stream ends.
export async function* streamServiceLog(
  ctx: PreviewsContext,
  log: ServiceLog,
): AsyncGenerator<LogLine, void, undefined> {
  const record = log.target.record;

  const stop = new AbortController();

  const unsubscribe = ctx.changes.subscribe(record.id, () => {
    ctx.background.run(`watch the end of ${record.id}`, async () => {
      const current = await ctx.store.read(record.id);

      if (current === null || current.end !== null) {
        stop.abort();
      }
    });
  });

  const release = ctx.operations.addUse(record.id);

  try {
    const command = buildComposeCommand({
      args: [
        'logs',
        '--no-color',
        '--no-log-prefix',
        '--timestamps',
        '--tail',
        String(log.tail),
        ...(log.follow ? ['--follow'] : []),
        log.service,
      ],
      url: log.target.machine.url,
      commit: log.target.commit,
      signal: log.signal === undefined ? stop.signal : AbortSignal.any([log.signal, stop.signal]),
    });

    const running = await ctx.machines.run(record.machineName, command);

    if (running.kind === 'not-found') {
      return;
    }

    if (log.follow) {
      startSleepWatch(ctx, record.machineName, stop);
    }

    const splitter = createLineSplitter();

    for await (const chunk of running.output) {
      for (const line of splitter.push(chunk)) {
        yield parseLogLine(line, ctx.clock.now());
      }
    }

    for (const line of splitter.flush()) {
      yield parseLogLine(line, ctx.clock.now());
    }
  } finally {
    stop.abort();

    unsubscribe();
    release();

    await ctx.store.update(record.id, { lastUsedAtMs: ctx.clock.now() });
  }
}

// A host may sleep a machine without saying so, and may leave the command's output open, so a follow
// asks it now and then until the stream stops.
function startSleepWatch(ctx: PreviewsContext, name: string, stop: AbortController): void {
  let cancel: (() => void) | undefined;

  const arm = () => {
    cancel = ctx.clock.schedule(() => {
      arm();

      ctx.background.run(`watch the sleep of ${name}`, async () => {
        const machines = await ctx.machines.list();

        if (!machines.some((machine) => machine.name === name && machine.state === 'awake')) {
          stop.abort();
        }
      });
    }, followCheckMs);
  };

  arm();

  stop.signal.addEventListener('abort', () => {
    cancel?.();
  });
}
