import type { PreviewsContext } from '../core/create-context.ts';
import type { PreviewEnd, PreviewRecord } from '../types.ts';

// Records a preview's end and stops its work, and leaves its machine to the caller. Null when no
// live preview has the ID.
export async function writeEnd(
  ctx: PreviewsContext,
  id: string,
  reason: PreviewEnd['reason'],
): Promise<PreviewRecord | null> {
  const ended = await ctx.store.update(id, {
    end: { atMs: ctx.clock.now(), reason },
    work: null,
  });

  if (ended !== null) {
    ctx.log(`preview ${id} ended: ${reason}`);
    ctx.operations.abort(id);
    ctx.changes.notify(id);
  }

  return ended;
}
