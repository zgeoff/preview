import { expect, test } from 'bun:test';
import { createTestPreviews } from './create-test-previews.ts';
import { seedPullRequest } from './seed-pull-request.ts';

test('it seeds pull request 4 at a new head commit', async () => {
  const ctx = createTestPreviews();
  const head = seedPullRequest(ctx);

  const listed = await ctx.codeHost.listPullRequests('acme/greenhouse');

  expect(listed).toStrictEqual([{ number: 4, headCommit: head }]);
});

test('it applies the files it is given', async () => {
  const ctx = createTestPreviews();
  const head = seedPullRequest(ctx, {});

  const file = await ctx.codeHost.readFile({
    repo: 'acme/greenhouse',
    commit: head,
    path: 'preview/compose.yaml',
  });

  expect(file).toBeNull();
});
