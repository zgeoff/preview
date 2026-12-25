import { expect, test } from 'bun:test';
import { createTestPreviews } from '../test-utils/create-test-previews.ts';
import { seedPreview } from '../test-utils/seed-preview.ts';

test('it sets the expiry from now', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.clock.advance(3_600_000);

  const extended = await ctx.previews.extend({ previewID: seeded.id, expiresIn: '3d' });

  expect(extended).toMatchObject({ preview: { expiresAt: '2026-01-08T10:00:00.000Z' } });
});

test('it refuses an expiry over the cap', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);
  const extended = await ctx.previews.extend({ previewID: seeded.id, expiresIn: '169h' });

  expect(extended).toStrictEqual({ kind: 'expiry-over-cap', cap: '7d' });
});

test.each([
  ['an unknown preview', 'pv_none00', 'preview-not-found'],
  ['an ended preview', 'pv_p00001', 'preview-ended'],
])('it refuses to extend %s', async (_label, previewID, kind) => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  await ctx.previews.end(seeded.id);

  const extended = await ctx.previews.extend({ previewID, expiresIn: '1d' });

  expect(extended).toMatchObject({ kind });
});
