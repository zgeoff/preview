import type { PreviewsContext } from '../core/create-context.ts';
import { endPreview } from '../preview/end-preview.ts';

export async function endExpiredPreviews(ctx: PreviewsContext): Promise<void> {
  const records = await ctx.store.list();

  const nowMs = ctx.clock.now();

  for (const record of records) {
    if (record.expiresAtMs !== null && record.expiresAtMs <= nowMs) {
      await endPreview(ctx, record.id, 'expired');
    }
  }
}
