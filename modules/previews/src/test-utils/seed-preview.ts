import invariant from 'tiny-invariant';
import type { TestPreviews } from './create-test-previews.ts';

export const composeText = 'x-preview:\n  health: /health\nservices:\n  web: {}\n  db: {}\n';

export interface SeededPreview {
  readonly id: string;
  readonly commit: string;
  readonly machineName: string;
}

// A preview of `main` whose first deploy has ended, however it ended.
export async function seedPreview(
  ctx: TestPreviews,
  text: string = composeText,
): Promise<SeededPreview> {
  const commit = ctx.codeHost.addCommit({
    repo: 'acme/greenhouse',
    ref: 'main',
    files: { 'preview/compose.yaml': text },
  });

  const created = await ctx.previews.create({ repo: 'acme/greenhouse', ref: 'main' });

  invariant(created.kind === 'ok');

  const id = created.preview.previewID;

  await ctx.previews.wait(id);

  const record = await ctx.store.read(id);

  invariant(record !== null);

  return { id, commit, machineName: record.machineName };
}
