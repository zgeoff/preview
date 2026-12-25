import type { PreviewsContext } from '../core/create-context.ts';
import { collectHolds } from '../machine/collect-holds.ts';

// Keeps each preview awake for the idle time after its last use, on a host that would put its
// machine to sleep sooner.
export async function holdUsedPreviews(ctx: PreviewsContext): Promise<void> {
  const records = await ctx.store.list();
  const machines = await ctx.machines.list();

  const holds = collectHolds({
    records,
    machines,
    nowMs: ctx.clock.now(),
    idleForMs: ctx.config.idleAfterMs,
  });

  // together, so a machine that fails its hold costs no other machine its own
  await Promise.all(holds.map((hold) => ctx.machines.hold(hold.machineName, hold.forMs)));
}
