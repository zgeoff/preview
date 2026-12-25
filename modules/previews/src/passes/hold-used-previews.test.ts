import { expect, test } from 'bun:test';
import { createTestPreviews } from '../test-utils/create-test-previews.ts';
import { seedPreview } from '../test-utils/seed-preview.ts';

test('it holds an awake preview for what is left of the idle time after its last use', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.clock.advance(10 * 60_000);

  await ctx.previews.holdUsed();

  expect(ctx.machines.holds).toStrictEqual([{ name: seeded.machineName, forMs: 20 * 60_000 }]);
});

test('it holds from the last request that the machine host saw', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.clock.advance(40 * 60_000);

  const now = new Date(ctx.clock.now()).toISOString();

  ctx.machines.setLastRequest(seeded.machineName, now);

  await ctx.previews.holdUsed();

  expect(ctx.machines.holds).toStrictEqual([{ name: seeded.machineName, forMs: 30 * 60_000 }]);
});

test('it lets go of a preview that nobody used for the idle time', async () => {
  const ctx = createTestPreviews();

  await seedPreview(ctx);

  ctx.clock.advance(30 * 60_000);

  await ctx.previews.holdUsed();

  expect(ctx.machines.holds).toStrictEqual([]);
});

test('it never holds a preview that is asleep, because a hold would wake it', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setState(seeded.machineName, 'asleep');

  await ctx.previews.holdUsed();

  expect(ctx.machines.holds).toStrictEqual([]);
});
