import invariant from 'tiny-invariant';
import type { TestPreviews } from './create-test-previews.ts';
import { composeText } from './seed-preview.ts';

// Creates a preview of `main` and returns its ID without waiting for the deploy.
export async function seedCreatedPreview(ctx: TestPreviews): Promise<string> {
  ctx.codeHost.addCommit({
    repo: 'acme/greenhouse',
    ref: 'main',
    files: { 'preview/compose.yaml': composeText },
  });

  const created = await ctx.previews.create({ repo: 'acme/greenhouse', ref: 'main' });

  invariant(created.kind === 'ok');

  return created.preview.previewID;
}
