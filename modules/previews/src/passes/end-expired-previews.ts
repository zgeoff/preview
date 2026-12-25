import type { PreviewsContext } from '../core/create-context.ts';
import { endPreview } from '../preview/end-preview.ts';
import type { PreviewRecord } from '../types.ts';

export async function endExpiredPreviews(ctx: PreviewsContext): Promise<void> {
  const records = await ctx.store.list();

  const nowMs = ctx.clock.now();

  for (const record of records) {
    if (isExpired(record, nowMs)) {
      await endIfExpired(ctx, record.id);
    }
  }
}

function isExpired(record: PreviewRecord, nowMs: number): boolean {
  return record.expiresAtMs !== null && record.expiresAtMs <= nowMs;
}

// Reads the preview again, in turn with any extension of it, so the list above ends nothing.
function endIfExpired(ctx: PreviewsContext, id: string): Promise<void> {
  return ctx.operations.withDecision(id, async () => {
    const record = await ctx.store.read(id);

    if (record !== null && isExpired(record, ctx.clock.now())) {
      await endPreview(ctx, id, 'expired');
    }
  });
}
