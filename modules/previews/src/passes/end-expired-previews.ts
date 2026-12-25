import type { PreviewsContext } from '../core/create-context.ts';
import { removeMachine } from '../machine/remove-machine.ts';
import { writeEnd } from '../preview/write-end.ts';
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

// Reads the preview again, in turn with any extension of it, so the list above ends nothing. The
// machine goes in the background, so a silent host holds up neither the pass nor the preview.
async function endIfExpired(ctx: PreviewsContext, id: string): Promise<void> {
  const ended = await ctx.operations.withDecision(id, async () => {
    const record = await ctx.store.read(id);

    if (record === null || !isExpired(record, ctx.clock.now())) {
      return null;
    }

    const written = await writeEnd(ctx, id, 'expired');

    return written;
  });

  if (ended !== null) {
    ctx.background.run(`remove the machine of ${id}`, () => removeMachine(ctx, ended.machineName));
  }
}
