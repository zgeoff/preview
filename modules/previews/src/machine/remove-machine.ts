import type { PreviewsContext } from '../core/create-context.ts';
import { formatErrorName } from '../format-error-name.ts';

// Deletes an ended preview's machine, when the host has one by that name. A failure is only logged,
// because the orphan sweep deletes the machine later, as it does one that the host makes late.
export async function removeMachine(ctx: PreviewsContext, name: string): Promise<void> {
  try {
    const machines = await ctx.machines.list();

    if (!machines.some((machine) => machine.name === name)) {
      return;
    }

    await ctx.machines.remove(name);
  } catch (error) {
    ctx.log(`could not remove machine ${name}: ${formatErrorName(error)}`);
  }
}
