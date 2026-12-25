import type { LogLine, ReadLogs } from '@stickybeak/contract';
import { waitUntil } from '@zgeoff/std';
import { defaultTailLines } from '../constants.ts';
import type { PreviewsContext } from '../core/create-context.ts';
import type { BuildLine, LogsResult } from '../types.ts';
import { openService } from './open-service.ts';
import { streamServiceLog } from './stream-service-log.ts';

// The newest deploy's build output, or one Compose service's log. The signal ends a followed log.
export async function readLogs(
  ctx: PreviewsContext,
  input: ReadLogs,
  signal?: AbortSignal,
): Promise<LogsResult> {
  const record = await ctx.store.read(input.previewID);

  if (record === null) {
    return { kind: 'preview-not-found' };
  }

  if (input.source.kind === 'build') {
    await ctx.store.update(record.id, { lastUsedAtMs: ctx.clock.now() });

    return { kind: 'ok', lines: streamBuildLog(ctx, input, signal) };
  }

  const opened = await openService(ctx, record.id, input.source.service);

  if (opened.kind !== 'ok') {
    return opened;
  }

  // the stream holds the preview awake only while it is read, so one that nobody starts holds nothing
  opened.target.release();

  return {
    kind: 'ok',
    lines: streamServiceLog(ctx, {
      target: opened.target,
      service: input.source.service,
      tail: input.tail ?? defaultTailLines,
      follow: input.follow === true,
      signal,
    }),
  };
}

async function* streamBuildLog(
  ctx: PreviewsContext,
  input: ReadLogs,
  signal: AbortSignal | undefined,
): AsyncGenerator<LogLine, void, undefined> {
  let read = await readBuild(ctx, input.previewID, 0);

  let afterSeq = read.lines.at(-1)?.seq ?? 0;
  let lines: readonly BuildLine[] = read.lines.slice(-(input.tail ?? defaultTailLines));

  for (;;) {
    for (const line of lines) {
      yield { at: new Date(line.atMs).toISOString(), text: line.text };
    }

    if (input.follow !== true || !read.isDeploying) {
      return;
    }

    const seen = afterSeq;

    const waited = await waitUntil({
      read: async () => {
        const next = await readBuild(ctx, input.previewID, seen);

        return next;
      },
      isDone: (next) => next.lines.length > 0 || !next.isDeploying,
      onChange: (wake) => ctx.changes.subscribe(input.previewID, wake),
      clock: ctx.clock,
      ...(signal === undefined ? {} : { signal }),
    });

    if (!waited.done) {
      return;
    }

    read = waited.value;
    lines = read.lines;
    afterSeq = lines.at(-1)?.seq ?? afterSeq;
  }
}

interface BuildRead {
  readonly lines: readonly BuildLine[];
  readonly isDeploying: boolean;
}

async function readBuild(ctx: PreviewsContext, id: string, afterSeq: number): Promise<BuildRead> {
  // the work is read first, so a deploy that ends in between leaves no line unread
  const record = await ctx.store.read(id);
  const lines = await ctx.store.readBuildLog(id, afterSeq);

  return { lines, isDeploying: record !== null && record.work !== null };
}
