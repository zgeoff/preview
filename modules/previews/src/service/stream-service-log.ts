import type { LogLine } from '@stickybeak/contract';
import { followCheckMs } from '../constants.ts';
import type { PreviewsContext } from '../core/create-context.ts';
import { formatErrorName } from '../format-error-name.ts';
import { readMachines } from '../machine/read-machines.ts';
import { buildComposeCommand } from '../machine/run-compose.ts';
import { createLineSplitter } from './create-line-splitter.ts';
import { openService } from './open-service.ts';
import { parseLogLine } from './parse-log-line.ts';

export interface ServiceLog {
  readonly previewID: string;
  readonly service: string;
  readonly tail: number;
  readonly follow: boolean;
  readonly signal: AbortSignal | undefined;
}

// A followed log ends when the machine sleeps or the preview ends. The first read opens the service
// again, because a redeploy may have replaced the stack since the call, and ends the stream when it
// can't. The preview counts as in use from then until the stream ends.
export async function* streamServiceLog(
  ctx: PreviewsContext,
  log: ServiceLog,
): AsyncGenerator<LogLine, void, undefined> {
  const id = log.previewID;

  const stop = new AbortController();

  const unsubscribe = ctx.changes.subscribe(id, () => {
    ctx.background.run(`watch the end of ${id}`, async () => {
      const current = await ctx.store.read(id);

      if (current === null || current.end !== null) {
        stop.abort();
      }
    });
  });

  let release: (() => void) | undefined;

  try {
    const opened = await openService(ctx, id, log.service);

    if (opened.kind !== 'ok') {
      return;
    }

    const target = opened.target;

    release = target.release;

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
      url: target.machine.url,
      commit: target.commit,
      signal: log.signal === undefined ? stop.signal : AbortSignal.any([log.signal, stop.signal]),
    });

    const running = await ctx.machines.run(target.record.machineName, command);

    if (running.kind === 'not-found') {
      return;
    }

    if (log.follow) {
      startSleepWatch(ctx, target.record.machineName, stop);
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
    release?.();

    await ctx.store.update(id, { lastUsedAtMs: ctx.clock.now() });
  }
}

// A host may sleep a machine without saying so, and may leave the command's output open, so a follow
// asks it now and then until the stream stops. Each question waits for the last one's answer.
function startSleepWatch(ctx: PreviewsContext, name: string, stop: AbortController): void {
  ctx.background.run(`watch the sleep of ${name}`, async (signal) => {
    const ended = AbortSignal.any([signal, stop.signal]);

    for (;;) {
      await ctx.clock.sleep(followCheckMs, ended);

      if (ended.aborted) {
        return;
      }

      const isAwake = await probeAwake(ctx, name);

      if (!isAwake) {
        stop.abort();
      }
    }
  });
}

// A host that says nothing within the limit counts as asleep, and one that fails to answer is asked
// again later.
async function probeAwake(ctx: PreviewsContext, name: string): Promise<boolean> {
  try {
    const machines = await readMachines(ctx);

    return machines?.some((machine) => machine.name === name && machine.state === 'awake') ?? false;
  } catch (error) {
    ctx.log(`could not read the state of ${name}: ${formatErrorName(error)}`);

    return true;
  }
}
