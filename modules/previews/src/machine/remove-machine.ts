import type { PreviewsContext } from '../core/create-context.ts';

// Deletes an ended preview's machine. A failure is only logged, because the orphan sweep deletes
// the machine later.
export async function removeMachine(ctx: PreviewsContext, name: string): Promise<void> {
  try {
    await ctx.machines.remove(name);
  } catch (error) {
    ctx.log(`could not remove machine ${name}: ${String(error)}`);
  }
}
