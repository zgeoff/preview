import type { PreviewsContext } from '../core/create-context.ts';
import { removeMachine } from '../machine/remove-machine.ts';

// Deletes each of the deployment's machines that no live preview owns. This finishes an end that
// failed halfway.
export async function removeOrphanMachines(ctx: PreviewsContext): Promise<void> {
  // the machines are listed first: a preview's record exists before its machine does
  const machines = await ctx.machines.list();
  const records = await ctx.store.list();

  const owned = new Set(records.map((record) => record.machineName));

  for (const machine of machines) {
    if (!owned.has(machine.name)) {
      await removeMachine(ctx, machine.name);
    }
  }
}
