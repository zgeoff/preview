import type { PreviewsContext } from '../core/create-context.ts';
import { collectIdlePreviews } from './collect-idle-previews.ts';
import { readMachines } from './read-machines.ts';

// Puts one preview to sleep when it is still idle for `idleForMs`. Returns whether it sleeps now.
export async function sleepPreview(
  ctx: PreviewsContext,
  id: string,
  idleForMs: number,
): Promise<boolean> {
  const isAsleep = await ctx.operations.withDecision(id, async () => {
    const record = await ctx.store.read(id);
    const machines = await readMachines(ctx);

    const [idle] = collectIdlePreviews({
      records: record === null ? [] : [record],
      machines: machines ?? [],
      busyIDs: ctx.operations.collectBusyIDs(),
      nowMs: ctx.clock.now(),
      idleForMs,
    });

    if (idle === undefined) {
      return false;
    }

    let isSlept = false;

    await ctx.operations.start(id, 'sleep', async () => {
      const result = await ctx.machines.sleep(idle.machineName);

      isSlept = result.kind === 'asleep';

      return 'done';
    });

    ctx.changes.notify(id);

    return isSlept;
  });

  return isAsleep;
}
