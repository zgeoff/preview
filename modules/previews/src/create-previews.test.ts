import { expect, test } from 'bun:test';
import type { CreatePreview } from '@stickybeak/contract';
import { waitFor } from '@zgeoff/testing';
import { runClockUntil } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { createTestPreviews } from './test-utils/create-test-previews.ts';
import { composeText, seedPreview } from './test-utils/seed-preview.ts';
import type { PreviewError } from './types.ts';

test('it creates a queued preview that expires after the default', async () => {
  const ctx = createTestPreviews();

  const commit = ctx.codeHost.addCommit({
    repo: 'acme/greenhouse',
    ref: 'main',
    files: { 'preview/compose.yaml': composeText },
  });

  const created = await ctx.previews.create({ repo: 'acme/greenhouse', ref: 'main' });

  expect(created).toStrictEqual({
    kind: 'ok',
    preview: {
      previewID: 'pv_p00001',
      repo: 'acme/greenhouse',
      source: { kind: 'ref', ref: 'main' },
      status: 'queued',
      commit,
      deployedCommit: null,
      linkURL: 'https://preview.test/open/pv_p00001',
      url: null,
      failure: null,
      createdAt: '2026-01-05T09:00:00.000Z',
      expiresAt: '2026-01-06T09:00:00.000Z',
    },
  });
});

test.each<[string, CreatePreview, PreviewError]>([
  [
    'a repo the config does not allow',
    { repo: 'acme/shed', ref: 'main' },
    { kind: 'repo-not-allowed', repo: 'acme/shed' },
  ],
  [
    'an unknown ref',
    { repo: 'acme/greenhouse', ref: 'nowhere' },
    { kind: 'ref-not-found', ref: 'nowhere' },
  ],
  [
    'a SHA as the ref',
    { repo: 'acme/greenhouse', ref: 'b'.repeat(40) },
    { kind: 'ref-not-found', ref: 'b'.repeat(40) },
  ],
  [
    "a commit outside the ref's history",
    { repo: 'acme/greenhouse', ref: 'main', commit: 'b'.repeat(40) },
    { kind: 'commit-not-in-ref', commit: 'b'.repeat(40), ref: 'main' },
  ],
  [
    'an expiry over the cap',
    { repo: 'acme/greenhouse', ref: 'main', expiresIn: '8d' },
    { kind: 'expiry-over-cap', cap: '7d' },
  ],
])('it refuses to create a preview of %s', async (_label, input, refusal) => {
  const ctx = createTestPreviews();

  ctx.codeHost.addCommit({
    repo: 'acme/greenhouse',
    ref: 'main',
    files: { 'preview/compose.yaml': composeText },
  });

  const created = await ctx.previews.create(input);
  const listed = await ctx.previews.list();

  expect({ created, listed }).toStrictEqual({ created: refusal, listed: [] });
});

test('it refuses to create a preview of a commit with no Compose file', async () => {
  const ctx = createTestPreviews();
  const commit = ctx.codeHost.addCommit({ repo: 'acme/greenhouse', ref: 'main', files: {} });

  const created = await ctx.previews.create({ repo: 'acme/greenhouse', ref: 'main' });

  expect(created).toStrictEqual({ kind: 'compose-file-missing', commit });
});

test('it says that GitHub is unavailable when the code host does not answer', async () => {
  const ctx = createTestPreviews();

  ctx.codeHost.setFailing(true);

  const created = await ctx.previews.create({ repo: 'acme/greenhouse', ref: 'main' });

  expect(created).toStrictEqual({ kind: 'github-unavailable' });
});

test('it takes a repo of an owner that the config allows whole', async () => {
  const ctx = createTestPreviews();

  ctx.codeHost.addCommit({
    repo: 'orchard/plums',
    ref: 'main',
    files: { 'preview/compose.yaml': composeText },
  });

  const created = await ctx.previews.create({ repo: 'orchard/plums', ref: 'main' });

  expect(created).toMatchObject({ kind: 'ok' });
});

test.each(['read', 'open', 'wait', 'end'] as const)(
  'it says that no preview has an unknown ID on %s',
  async (method) => {
    const ctx = createTestPreviews();

    const result = await ctx.previews[method]('pv_none00');

    expect(result).toStrictEqual({ kind: 'preview-not-found' });
  },
);

test('it returns from a wait after 60 seconds with a deploy still running', async () => {
  const ctx = createTestPreviews();

  ctx.machines.setBehaviour((run) => (run.argv.includes('up') ? { hangs: true } : undefined));

  ctx.codeHost.addCommit({
    repo: 'acme/greenhouse',
    ref: 'main',
    files: { 'preview/compose.yaml': composeText },
  });

  await ctx.previews.create({ repo: 'acme/greenhouse', ref: 'main' });

  await waitFor(() => {
    expect(ctx.machines.runs).toHaveLength(2);
  });

  const waiting = ctx.previews.wait('pv_p00001');

  await waitFor(() => {
    expect(ctx.clock.delays).toContain(60_000);
  });

  ctx.clock.advance(60_000);

  const waited = await waiting;

  expect(waited).toMatchObject({ preview: { status: 'building' } });
});

test('it lists previews newest first, without ended ones', async () => {
  const ctx = createTestPreviews();

  const first = await seedPreview(ctx);

  ctx.clock.advance(1000);

  const second = await seedPreview(ctx);

  ctx.clock.advance(1000);

  const third = await seedPreview(ctx);

  await ctx.previews.end(second.id);

  const listed = await ctx.previews.list();

  expect(listed.map((preview) => preview.previewID)).toStrictEqual([third.id, first.id]);
});

test('it keeps the build log of an ended preview readable', async () => {
  const ctx = createTestPreviews();

  ctx.machines.setBehaviour((run) => (run.argv.includes('up') ? { stdout: 'built\n' } : undefined));

  const seeded = await seedPreview(ctx);

  await ctx.previews.end(seeded.id);

  const logs = await ctx.previews.readLogs({ previewID: seeded.id, source: { kind: 'build' } });

  invariant(logs.kind === 'ok');

  const lines = await Array.fromAsync(logs.lines);

  expect(lines).toStrictEqual([{ at: '2026-01-05T09:00:00.000Z', text: 'built' }]);
});

test('it deploys a new preview when the machine host fails the read of its view', async () => {
  const ctx = createTestPreviews();

  ctx.codeHost.addCommit({
    repo: 'acme/greenhouse',
    ref: 'main',
    files: { 'preview/compose.yaml': composeText },
  });

  ctx.machines.failNextList();

  await expect(ctx.previews.create({ repo: 'acme/greenhouse', ref: 'main' })).toReject();

  await ctx.previews.wait('pv_p00001');

  const read = await ctx.previews.read('pv_p00001');

  expect(read).toMatchObject({ preview: { status: 'ready' } });
});

test('it stops while the code host has not answered', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.codeHost.holdNextRead();

  await ctx.previews.redeploy({ previewID: seeded.id });

  await waitFor(() => {
    expect(ctx.codeHost.filesRead).toHaveLength(3);
  });

  let isStopped = false;

  const stopping = (async () => {
    await ctx.previews.stop();

    isStopped = true;
  })();

  await runClockUntil(ctx.clock, () => isStopped, { maxMs: 10_000 });
  await stopping;

  const record = await ctx.store.read(seeded.id);

  expect(record).toMatchObject({ work: { step: 'read-compose' }, failure: null });
});
