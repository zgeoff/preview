import { expect, test } from 'bun:test';
import { createTestPreviews } from '../test-utils/create-test-previews.ts';
import { composeText, seedPreview } from '../test-utils/seed-preview.ts';
import { seedPullRequest } from '../test-utils/seed-pull-request.ts';

test.each([
  ['deletes the record of a preview 30 days after its end', 30 * 86_400_000, null],
  ['keeps the record of a preview that ended 29 days ago', 29 * 86_400_000, 'pv_p00001'],
])('it %s', async (_label, afterMs, kept) => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  await ctx.previews.end(seeded.id);

  ctx.clock.advance(afterMs);

  await ctx.previews.removeOldRecords();

  const record = await ctx.store.read(seeded.id);

  expect(record?.id ?? null).toBe(kept);
});

test('it keeps an old record while its pull request is open', async () => {
  const ctx = createTestPreviews();

  ctx.codeHost.openPullRequest('acme/greenhouse', {
    number: 4,
    headCommit: ctx.codeHost.addCommit({
      repo: 'acme/greenhouse',
      ref: 'main',
      files: { 'preview/compose.yaml': composeText },
    }),
  });

  await ctx.previews.syncPullRequests('acme/greenhouse');
  await ctx.previews.end('pv_p00001');

  ctx.clock.advance(31 * 86_400_000);

  await ctx.previews.removeOldRecords();

  const kept = await ctx.store.read('pv_p00001');

  ctx.codeHost.closePullRequest('acme/greenhouse', 4);

  await ctx.previews.syncPullRequests('acme/greenhouse');
  await ctx.previews.removeOldRecords();

  const removed = await ctx.store.read('pv_p00001');

  expect({ kept: kept?.id, removed }).toStrictEqual({ kept: 'pv_p00001', removed: null });
});

test('it keeps the record of a dropped repo until its pull request closes', async () => {
  const ctx = createTestPreviews();

  seedPullRequest(ctx);

  await ctx.previews.syncPullRequests('acme/greenhouse');

  const restarted = ctx.createRestarted({ repos: [] });

  await restarted.recover();

  ctx.clock.advance(31 * 86_400_000);

  await restarted.removeOldRecords();

  const kept = await ctx.store.read('pv_p00001');

  ctx.codeHost.closePullRequest('acme/greenhouse', 4);

  await restarted.removeOldRecords();

  const removed = await ctx.store.read('pv_p00001');

  expect({ kept: kept?.id, removed }).toStrictEqual({ kept: 'pv_p00001', removed: null });
});
