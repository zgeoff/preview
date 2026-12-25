import { hostAnswerLimitMs } from '../constants.ts';
import type { PreviewsContext } from '../core/create-context.ts';
import type { Machine } from '../types.ts';

// What the machine host has now, or null when it says nothing within the limit, so a silent host
// holds up no decision for longer.
export async function readMachines(ctx: PreviewsContext): Promise<readonly Machine[] | null> {
  const gaveUp = Promise.withResolvers<null>();

  const cancel = ctx.clock.schedule(() => {
    gaveUp.resolve(null);
  }, hostAnswerLimitMs);

  try {
    return await Promise.race([ctx.machines.list(), gaveUp.promise]);
  } finally {
    cancel();
  }
}
