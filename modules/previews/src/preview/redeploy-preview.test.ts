import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { createTestPreviews } from '../test-utils/create-test-previews.ts';
import { composeText, seedPreview } from '../test-utils/seed-preview.ts';

test('it moves a preview to another ref and deploys it', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const commit = ctx.codeHost.addCommit({
    repo: 'acme/greenhouse',
    ref: 'seedlings',
    files: { 'preview/compose.yaml': composeText },
  });

  await ctx.previews.redeploy({ previewID: seeded.id, ref: 'seedlings' });
  await ctx.previews.wait(seeded.id);

  const read = await ctx.previews.read(seeded.id);

  expect(read).toMatchObject({
    preview: { status: 'ready', commit, source: { kind: 'ref', ref: 'seedlings' } },
  });
});

test('it refuses to redeploy while a deploy runs', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setBehaviour((run) => (run.argv.includes('up') ? { hangs: true } : undefined));

  await ctx.previews.redeploy({ previewID: seeded.id });

  await waitFor(() => {
    expect(ctx.machines.runs).toHaveLength(5);
  });

  const again = await ctx.previews.redeploy({ previewID: seeded.id });

  expect(again).toStrictEqual({ kind: 'busy', status: 'building' });
});

test('it starts one deploy for two redeploys asked at once', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const results = await Promise.all([
    ctx.previews.redeploy({ previewID: seeded.id }),
    ctx.previews.redeploy({ previewID: seeded.id }),
  ]);

  expect(results.map((result) => result.kind)).toStrictEqual(['ok', 'busy']);
});

test('it refuses a ref on the preview of a pull request', async () => {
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

  const redeployed = await ctx.previews.redeploy({ previewID: 'pv_p00001', ref: 'main' });
  const extended = await ctx.previews.extend({ previewID: 'pv_p00001', expiresIn: '1d' });

  expect({ redeployed, extended }).toStrictEqual({
    redeployed: { kind: 'follows-pull-request' },
    extended: { kind: 'follows-pull-request' },
  });
});

test('it redeploys when the machine host fails the read of the view', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.failNextList();

  await expect(ctx.previews.redeploy({ previewID: seeded.id })).toReject();

  await ctx.previews.wait(seeded.id);

  const record = await ctx.store.read(seeded.id);

  expect(record?.work).toBeNull();
});
