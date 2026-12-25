import invariant from 'tiny-invariant';
import type { PreviewsContext } from '../core/create-context.ts';
import { parseDuration } from '../parse-duration.ts';
import type { PreviewResult } from '../types.ts';
import { readPreviewView } from './read-preview-view.ts';

export interface Extension {
  readonly previewID: string;
  readonly expiresIn: string;
}

// Runs as one decision about the preview, so the expiry pass can't end it on the old expiry.
export function extendPreview(ctx: PreviewsContext, input: Extension): Promise<PreviewResult> {
  return ctx.operations.withDecision(input.previewID, async () => {
    const extended = await writeExtension(ctx, input);

    return extended;
  });
}

async function writeExtension(ctx: PreviewsContext, input: Extension): Promise<PreviewResult> {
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

  if (extended === null) {
    return { kind: 'preview-ended' };
  }

  const preview = await readPreviewView(ctx, extended);

  return { kind: 'ok', preview };
}
