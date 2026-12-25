import { expect, test } from 'bun:test';
import { createTempDir } from '@zgeoff/testing/fs';
import { createGitRepo, readGitEnv, runGit } from '@zgeoff/testing/git';
import { readReleaseHistory } from './read-release-history.ts';

async function setupTest() {
  const env = readGitEnv(createTempDir('release-home').path);
  const folder = 'adapters/preview-store-sqlite/src/migrations';

  const repo = await createGitRepo(env, [
    { message: 'first', files: { [`${folder}/0001-previews-migration.ts`]: '' } },
    {
      message: 'second',
      files: {
        [`${folder}/0002-glaze-migration.ts`]: '',
        [`${folder}/0002-glaze-migration.test.ts`]: '',
      },
    },
  ]);

  const tag = (name: string, index: number) =>
    runGit(repo.path, env, ['tag', name, repo.commits[index] ?? '']);

  return { repo, tag };
}

test('it lists every migration for the first release', async () => {
  const ctx = await setupTest();

  await ctx.tag('v0.1.0', 1);

  const history = await readReleaseHistory(ctx.repo.path, ctx.repo.commits[1] ?? '');

  expect(history).toStrictEqual({
    tag: 'v0.1.0',
    since: null,
    migrations: [
      { version: 1, name: 'previews' },
      { version: 2, name: 'glaze' },
    ],
  });
});

test('it lists the migrations that the release before lacks', async () => {
  const ctx = await setupTest();

  await ctx.tag('v0.9.0', 0);
  await ctx.tag('v0.10.0', 1);

  const history = await readReleaseHistory(ctx.repo.path, ctx.repo.commits[1] ?? '');

  expect(history).toStrictEqual({
    tag: 'v0.10.0',
    since: 'v0.9.0',
    migrations: [{ version: 2, name: 'glaze' }],
  });
});

test('it reads a prerelease tag as a release', async () => {
  const ctx = await setupTest();

  await ctx.tag('v0.2.0-rc.1', 1);

  const history = await readReleaseHistory(ctx.repo.path, ctx.repo.commits[1] ?? '');

  expect(history.tag).toBe('v0.2.0-rc.1');
});

test('it takes the release, not its prerelease, as the one before a later release', async () => {
  const ctx = await setupTest();

  await ctx.tag('v0.2.0-rc.1', 0);
  await ctx.tag('v0.2.0', 0);
  await ctx.tag('v0.2.1', 1);

  const history = await readReleaseHistory(ctx.repo.path, ctx.repo.commits[1] ?? '');

  expect(history.since).toBe('v0.2.0');
});

test('it orders prereleases by number', async () => {
  const ctx = await setupTest();

  await ctx.tag('v0.3.0-rc.2', 0);
  await ctx.tag('v0.3.0-rc.10', 0);
  await ctx.tag('v0.3.0', 1);

  const history = await readReleaseHistory(ctx.repo.path, ctx.repo.commits[1] ?? '');

  expect(history.since).toBe('v0.3.0-rc.10');
});

test('it finds no tag on a commit that no release tagged', async () => {
  const ctx = await setupTest();

  await ctx.tag('v0.1.0', 0);

  const history = await readReleaseHistory(ctx.repo.path, ctx.repo.commits[1] ?? '');

  expect(history.tag).toBeNull();
});
