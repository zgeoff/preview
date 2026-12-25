import { expect, test } from 'bun:test';
import { createTestPreviews } from './create-test-previews.ts';
import { seedCreatedPreview } from './seed-created-preview.ts';

test('it seeds a preview of main', async () => {
  const ctx = createTestPreviews();

  const id = await seedCreatedPreview(ctx);
  const record = await ctx.store.read(id);

  expect(record).toMatchObject({ source: { kind: 'ref', ref: 'main' } });
});
