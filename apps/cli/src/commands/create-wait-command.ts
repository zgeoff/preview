import type { contract } from '@stickybeak/contract';
import type { ExtraCommand } from '@zgeoff/orpc-cli';

// `previews.wait` returns after 60 seconds at most, so this command calls it until the preview is
// neither queued nor building.
export function createWaitCommand(): ExtraCommand<typeof contract> {
  return {
    description: 'Waits until a preview is neither queued nor building, then prints it.',
    args: { 'preview-id': { type: 'positional', description: 'The preview, such as pv_k3f9x2.' } },
    run: async (context) => {
      const previewID = String(context.values['preview-id']);

      for (;;) {
        const preview = await context.client.previews.wait({ previewID });

        if (preview.status !== 'queued' && preview.status !== 'building') {
          return { kind: 'ok', output: preview };
        }
      }
    },
  };
}
