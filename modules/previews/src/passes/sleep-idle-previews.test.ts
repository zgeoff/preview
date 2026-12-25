import { expect, test } from 'bun:test';
import { createTestPreviews } from '../test-utils/create-test-previews.ts';
import { seedPreview } from '../test-utils/seed-preview.ts';

test('it puts a preview that nobody used for 30 minutes to sleep', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.clock.advance(30 * 60_000);

  await ctx.previews.sleepIdle();

  const read = await ctx.previews.read(seeded.id);

  expect(read).toMatchObject({ preview: { status: 'asleep' } });
});

test('it counts a request that the machine host saw as use', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.clock.advance(30 * 60_000);
  ctx.machines.setLastRequest(seeded.machineName, '2026-01-05T09:20:00.000Z');

  await ctx.previews.sleepIdle();

  const read = await ctx.previews.read(seeded.id);

  expect(read).toMatchObject({ preview: { status: 'ready' } });
});

test('it counts an open as use', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.clock.advance(20 * 60_000);

  await ctx.previews.open(seeded.id);

  ctx.clock.advance(20 * 60_000);

  await ctx.previews.sleepIdle();

  const read = await ctx.previews.read(seeded.id);

  expect(read).toMatchObject({ preview: { status: 'ready' } });
});
