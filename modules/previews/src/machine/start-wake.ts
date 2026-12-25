import type { PreviewsContext } from '../core/create-context.ts';
import type { PreviewRecord, WakeOutcome } from '../types.ts';
import { runWake } from './run-wake.ts';

// Starts the wake of a preview that nothing else runs for. Returns at once with the wake to await.
export function startWake(
  ctx: PreviewsContext,
  record: PreviewRecord,
): { readonly done: Promise<WakeOutcome> } {
  const done = ctx.operations.start(record.id, 'wake', async (signal) => {
    const outcome = await runWake(ctx, record, signal);

    return outcome;
  });

  return { done };
}
