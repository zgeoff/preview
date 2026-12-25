import { expect, test } from 'bun:test';
import { createTestPreviews } from '../test-utils/create-test-previews.ts';
import { composeText } from '../test-utils/seed-preview.ts';
import { seedPullRequest } from '../test-utils/seed-pull-request.ts';

test('it creates a waiting preview and comments its link and commit', async () => {
  const ctx = createTestPreviews();
  const commit = seedPullRequest(ctx);

  await ctx.previews.syncPullRequests('acme/greenhouse');

  const listed = await ctx.previews.list();

  expect({ listed, comments: ctx.codeHost.comments, specs: ctx.machines.specs }).toMatchObject({
    listed: [{ status: 'waiting', commit, expiresAt: null, source: { number: 4 } }],
    comments: [
      {
        repo: 'acme/greenhouse',
        pullRequest: 4,
        body: `<!-- preview -->\n**Preview:** [open](https://preview.test/open/pv_p00001) to run \`${commit.slice(0, 7)}\`. A push updates it the next time you\nopen it.`,
      },
    ],
    specs: [],
  });
});

test('it deploys a pull request preview on its first open', async () => {
  const ctx = createTestPreviews();

  seedPullRequest(ctx);

  await ctx.previews.syncPullRequests('acme/greenhouse');
  await ctx.previews.open('pv_p00001');
  await ctx.previews.wait('pv_p00001');

  const read = await ctx.previews.read('pv_p00001');

  expect(read).toMatchObject({ preview: { status: 'ready' } });
});

test('it moves a pushed preview to waiting and keeps the old commit running', async () => {
  const ctx = createTestPreviews();
  const first = seedPullRequest(ctx);

  await ctx.previews.syncPullRequests('acme/greenhouse');
  await ctx.previews.open('pv_p00001');
  await ctx.previews.wait('pv_p00001');

  const second = seedPullRequest(ctx);

  await ctx.previews.syncPullRequests('acme/greenhouse');

  const read = await ctx.previews.read('pv_p00001');

  expect({
    read,
    runs: ctx.machines.runs.length,
    comments: ctx.codeHost.comments.length,
  }).toMatchObject({
    read: { preview: { status: 'waiting', commit: second, deployedCommit: first } },
    runs: 2,
    comments: 2,
  });
});

test('it writes the comment only when its text changes', async () => {
  const ctx = createTestPreviews();

  seedPullRequest(ctx);

  await ctx.previews.syncPullRequests('acme/greenhouse');
  await ctx.previews.syncPullRequests('acme/greenhouse');

  expect(ctx.codeHost.comments).toHaveLength(1);
});

test('it writes a failed comment again on the next read', async () => {
  const ctx = createTestPreviews();

  seedPullRequest(ctx);

  ctx.codeHost.setCommentFailing(true);

  await ctx.previews.syncPullRequests('acme/greenhouse');

  ctx.codeHost.setCommentFailing(false);

  await ctx.previews.syncPullRequests('acme/greenhouse');

  expect(ctx.codeHost.comments).toHaveLength(1);
});

test('it ends the preview of a closed pull request and drops the link', async () => {
  const ctx = createTestPreviews();

  seedPullRequest(ctx);

  await ctx.previews.syncPullRequests('acme/greenhouse');

  ctx.codeHost.closePullRequest('acme/greenhouse', 4);

  await ctx.previews.syncPullRequests('acme/greenhouse');

  const read = await ctx.previews.read('pv_p00001');

  expect({ read, last: ctx.codeHost.comments.at(-1)?.body }).toMatchObject({
    read: { preview: { status: 'ended' } },
    last: '<!-- preview -->\n**Preview:** ended.',
  });
});

test('it keeps a preview whose open pull request the list missed', async () => {
  const ctx = createTestPreviews();

  seedPullRequest(ctx);

  await ctx.previews.syncPullRequests('acme/greenhouse');

  ctx.codeHost.setUnlisted(4);

  await ctx.previews.syncPullRequests('acme/greenhouse');

  const read = await ctx.previews.read('pv_p00001');

  expect(read).toMatchObject({ preview: { status: 'waiting' } });
});

test('it changes nothing when the read of the repo fails', async () => {
  const ctx = createTestPreviews();

  seedPullRequest(ctx);

  await ctx.previews.syncPullRequests('acme/greenhouse');

  ctx.codeHost.closePullRequest('acme/greenhouse', 4);
  ctx.codeHost.setFailing(true);

  await ctx.previews.syncPullRequests('acme/greenhouse');

  const read = await ctx.previews.read('pv_p00001');

  expect(read).toMatchObject({ preview: { status: 'waiting' } });
});

test('it ends the preview when a push removes the Compose file', async () => {
  const ctx = createTestPreviews();

  seedPullRequest(ctx);

  await ctx.previews.syncPullRequests('acme/greenhouse');

  seedPullRequest(ctx, {});

  await ctx.previews.syncPullRequests('acme/greenhouse');

  const read = await ctx.previews.read('pv_p00001');

  expect(read).toMatchObject({ preview: { status: 'ended' } });
});

test('it makes no preview for the head that a caller ended, until the next push', async () => {
  const ctx = createTestPreviews();

  seedPullRequest(ctx);

  await ctx.previews.syncPullRequests('acme/greenhouse');
  await ctx.previews.end('pv_p00001');
  await ctx.previews.syncPullRequests('acme/greenhouse');

  const held = await ctx.previews.list();

  seedPullRequest(ctx);

  await ctx.previews.syncPullRequests('acme/greenhouse');

  const pushed = await ctx.previews.list();

  expect({ held, pushed: pushed.map((preview) => preview.previewID) }).toStrictEqual({
    held: [],
    pushed: ['pv_p00002'],
  });
});

test('it makes a new preview when a pull request closes and reopens', async () => {
  const ctx = createTestPreviews();
  const head = seedPullRequest(ctx);

  await ctx.previews.syncPullRequests('acme/greenhouse');
  await ctx.previews.end('pv_p00001');

  ctx.codeHost.closePullRequest('acme/greenhouse', 4);

  await ctx.previews.syncPullRequests('acme/greenhouse');

  ctx.codeHost.openPullRequest('acme/greenhouse', { number: 4, headCommit: head });

  await ctx.previews.syncPullRequests('acme/greenhouse');

  const listed = await ctx.previews.list();

  expect(listed.map((preview) => preview.previewID)).toStrictEqual(['pv_p00002']);
});

test('it reads the Compose file of each head commit once', async () => {
  const ctx = createTestPreviews();

  seedPullRequest(ctx, {});

  await ctx.previews.syncPullRequests('acme/greenhouse');
  await ctx.previews.syncPullRequests('acme/greenhouse');

  expect(ctx.codeHost.filesRead).toHaveLength(1);
});

test('it runs one more read for the calls made during one', async () => {
  const ctx = createTestPreviews();

  seedPullRequest(ctx);

  await Promise.all([
    ctx.previews.syncPullRequests('acme/greenhouse'),
    ctx.previews.syncPullRequests('acme/greenhouse'),
    ctx.previews.syncPullRequests('acme/greenhouse'),
  ]);

  const listed = await ctx.previews.list();

  expect(listed).toHaveLength(1);
});

test('it keeps an ended preview ended when another pull request has the same head', async () => {
  const ctx = createTestPreviews();

  const commit = ctx.codeHost.addCommit({
    repo: 'acme/greenhouse',
    ref: 'main',
    files: { 'preview/compose.yaml': composeText },
  });

  ctx.codeHost.openPullRequest('acme/greenhouse', { number: 1, headCommit: commit });

  await ctx.previews.syncPullRequests('acme/greenhouse');
  await ctx.previews.end('pv_p00001');

  ctx.codeHost.openPullRequest('acme/greenhouse', { number: 2, headCommit: commit });

  await ctx.previews.syncPullRequests('acme/greenhouse');

  const live = await ctx.previews.list();

  expect(live.map((preview) => preview.source)).toStrictEqual([
    { kind: 'pull-request', number: 2 },
  ]);
});
