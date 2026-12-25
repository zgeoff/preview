import type { PreviewsContext } from '../core/create-context.ts';
import { removeMachine } from '../machine/remove-machine.ts';
import type { PreviewEnd, PreviewResult } from '../types.ts';
import { readPreviewView } from './read-preview-view.ts';

// Records the end before it deletes the machine, so no late result revives the preview. Ending an
// ended preview changes nothing.
export async function endPreview(
  ctx: PreviewsContext,
  id: string,
  reason: PreviewEnd['reason'],
): Promise<PreviewResult> {
  const ended = await ctx.store.update(id, {
    end: { atMs: ctx.clock.now(), reason },
    work: null,
  });

  const current = ended === null ? await ctx.store.read(id) : null;
  const record = ended ?? current;

  if (record === null) {
    return { kind: 'preview-not-found' };
  }

  if (ended !== null) {
    ctx.log(`preview ${id} ended: ${reason}`);
    ctx.operations.abort(id);
    ctx.changes.notify(id);

    await removeMachine(ctx, record.machineName);
  }

  const preview = await readPreviewView(ctx, record);

  return { kind: 'ok', preview };
}
