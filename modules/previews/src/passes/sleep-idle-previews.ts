import type { PreviewsContext } from '../core/create-context.ts';
import { collectIdlePreviews } from '../machine/collect-idle-previews.ts';
import { sleepPreview } from '../machine/sleep-preview.ts';

export async function sleepIdlePreviews(ctx: PreviewsContext): Promise<void> {
  const records = await ctx.store.list();
  const machines = await ctx.machines.list();

  const idleForMs = ctx.config.idleAfterMs;

  const idle = collectIdlePreviews({
    records,
    machines,
    busyIDs: ctx.operations.collectBusyIDs(),
    nowMs: ctx.clock.now(),
    idleForMs,
  });

  for (const record of idle) {
    await sleepPreview(ctx, record.id, idleForMs);
  }
}
