import invariant from 'tiny-invariant';
import type { PreviewsContext } from '../core/create-context.ts';
import { parseDuration } from '../parse-duration.ts';
import type { PreviewError, PreviewRecord, PreviewResult } from '../types.ts';
import { readPreviewView } from './read-preview-view.ts';

export interface Extension {
  readonly previewID: string;
  readonly expiresIn: string;
}

// Saves the expiry as one decision about the preview, so the expiry pass can't end it on the old
// one. The machine host is asked after it, so a silent host holds up no later decision.
export async function extendPreview(
  ctx: PreviewsContext,
  input: Extension,
): Promise<PreviewResult> {
  const result = await ctx.operations.withDecision(input.previewID, async () => {
    const written = await writeExtension(ctx, input);

    return written;
  });

  if (result.kind !== 'extended') {
    return result;
  }

  const preview = await readPreviewView(ctx, result.record);

  return { kind: 'ok', preview };
}

type Written = { kind: 'extended'; record: PreviewRecord } | PreviewError;

async function writeExtension(ctx: PreviewsContext, input: Extension): Promise<Written> {
  const record = await ctx.store.read(input.previewID);

  if (record === null) {
    return { kind: 'preview-not-found' };
  }

  if (record.end !== null) {
    return { kind: 'preview-ended' };
  }

  if (record.source.kind === 'pull-request') {
    return { kind: 'follows-pull-request' };
  }

  const lifetimeMs = parseDuration(input.expiresIn);
  const capMs = parseDuration(ctx.config.expiry.cap);

  invariant(lifetimeMs !== null && capMs !== null);

  if (lifetimeMs > capMs) {
    return { kind: 'expiry-over-cap', cap: ctx.config.expiry.cap };
  }

  const extended = await ctx.store.update(record.id, {
    expiresAtMs: ctx.clock.now() + lifetimeMs,
  });

  return extended === null ? { kind: 'preview-ended' } : { kind: 'extended', record: extended };
}
