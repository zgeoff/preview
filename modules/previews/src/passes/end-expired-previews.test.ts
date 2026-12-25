import { expect, test } from 'bun:test';
import { toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { runClockUntil } from '@zgeoff/testing/clock';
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

  ctx.clock.advance(25 * 3_600_000);

  // the pass lists the preview as expired, and the extension takes its turn before the pass does
  const pass = ctx.previews.endExpired();

  await ctx.previews.extend({ previewID: extended.id, expiresIn: '24h' });

  await pass;

  const read = await ctx.previews.read(extended.id);

  expect(read).toMatchObject({ preview: { status: 'ready' } });
});

test('it waits for no answer that an extension asks the machine host for', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.clock.advance(25 * 3_600_000);

  const release = ctx.machines.holdNextList();
  let isPassDone = false;

  const pass = (async () => {
    await ctx.previews.endExpired();

    isPassDone = true;
  })();

  const extending = ctx.previews.extend({ previewID: seeded.id, expiresIn: '24h' });

  await waitFor(() => {
    expect(isPassDone).toBeTrue();
  });

  release();

  await pass;

  const extended = await extending;

  expect(extended).toMatchObject({ preview: { status: 'ready' } });
});

test('it ends every expired preview while the machine host deletes none', async () => {
  const ctx = createTestPreviews();

  await seedPreview(ctx);
  await seedPreview(ctx);

  ctx.clock.advance(25 * 3_600_000);
  ctx.machines.holdNextRemove();

  await ctx.previews.endExpired();

  const live = await ctx.store.list();

  expect(live).toStrictEqual([]);
});

test('it ends an expired preview whose open the machine host never answers', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.clock.advance(25 * 3_600_000);
  ctx.machines.holdNextList();

  const opening = toSettledResult(ctx.previews.open(seeded.id));
  let isPassDone = false;

  const pass = (async () => {
    await ctx.previews.endExpired();

    isPassDone = true;
  })();

  await runClockUntil(ctx.clock, () => isPassDone, { maxMs: 120_000 });
  await pass;

  const opened = await opening;
  const record = await ctx.store.read(seeded.id);

  expect({ opened: opened.status, end: record?.end?.reason }).toStrictEqual({
    opened: 'rejected',
    end: 'expired',
  });
});
