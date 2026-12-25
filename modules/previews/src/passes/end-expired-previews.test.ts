import { expect, test } from 'bun:test';
import { createTestPreviews } from '../test-utils/create-test-previews.ts';
import { seedPreview } from '../test-utils/seed-preview.ts';

test.each([
  ['a preview whose time has passed', 24 * 3_600_000, 'ended'],
  ['nothing before the expiry', 23 * 3_600_000, 'ready'],
])('it ends %s', async (_label, afterMs, status) => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.clock.advance(afterMs);

  await ctx.previews.endExpired();

  const read = await ctx.previews.read(seeded.id);

  expect(read).toMatchObject({ preview: { status } });
});

test('it keeps a preview that was extended while the pass ran', async () => {
  const ctx = createTestPreviews();

  const extended = await seedPreview(ctx);

  await seedPreview(ctx);

  ctx.clock.advance(25 * 3_600_000);

  // the pass stays at the newer preview's machine while the older one is extended
  const release = ctx.machines.holdNextRemove();
  const pass = ctx.previews.endExpired();

  await ctx.previews.extend({ previewID: extended.id, expiresIn: '24h' });

  release();

  await pass;

  const read = await ctx.previews.read(extended.id);

  expect(read).toMatchObject({ preview: { status: 'ready' } });
});
