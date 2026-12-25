import { expect, test } from 'bun:test';
import { toSettledResult } from '@zgeoff/std';
import { createTempDir } from '@zgeoff/testing/fs';
import { createGitRepo, readGitEnv, runGit } from '@zgeoff/testing/git';
import { runImageRelease } from './run-image-release.ts';
import type { ImageBuild } from './types.ts';

// A registry and a release page in memory, over a repo whose one commit is tagged when a test asks.
async function setupTest() {
  const env = readGitEnv(createTempDir('release-home').path);

  const repo = await createGitRepo(env, [{ message: 'first', files: { 'a.txt': '' } }]);

  const commit = repo.commits[0] ?? '';
  const outDir = createTempDir('release-out').path;

  const tags = new Map<string, { digest: string; revision: string | null }>();

  const pushed: string[] = [];
  const assets: string[] = [];

  const failing = new Set<string>();

  const dependencies = {
    root: repo.path,
    commit,
    outDir,
    registry: {
      readImage: (ref: string) => Promise.resolve(tags.get(ref) ?? null),
      writeImage: (image: ImageBuild) => {
        if (failing.has(image.ref)) {
          return Promise.reject(new Error('the base registry is down'));
        }

        pushed.push(image.ref);

        const digest = `sha256:${String(pushed.length).repeat(64)}`;

        tags.set(image.ref, { digest, revision: image.revision });

        return Promise.resolve();
      },
    },
    releases: {
      readAssetNames: () => Promise.resolve(assets),
      writeAsset: (_tag: string, path: string) => {
        assets.push(path.slice(outDir.length + 1));

        return Promise.resolve();
      },
    },
    log: () => {},
  };

  const tag = () => runGit(repo.path, env, ['tag', 'v0.1.0', commit]);

  // a later push, whose run releases from the commit that this returns
  const pushLater = async () => {
    await runGit(repo.path, env, ['commit', '--allow-empty', '--message', 'later']);

    const head = await runGit(repo.path, env, ['rev-parse', 'HEAD']);

    return head.trim();
  };

  const readManifest = async (): Promise<unknown> => {
    const manifest: unknown = await Bun.file(`${outDir}/release.json`).json();

    return manifest;
  };

  return { dependencies, tag, pushLater, pushed, assets, failing, tags, readManifest };
}

test('it releases nothing when no release tag points at the commit', async () => {
  const ctx = await setupTest();

  await runImageRelease(ctx.dependencies);

  expect({ pushed: ctx.pushed, assets: ctx.assets }).toStrictEqual({ pushed: [], assets: [] });
});

test('it fails when the newest release was never shipped by its own run', async () => {
  const ctx = await setupTest();

  await ctx.tag();

  const commit = await ctx.pushLater();
  const settled = await toSettledResult(runImageRelease({ ...ctx.dependencies, commit }));

  expect({ settled, pushed: ctx.pushed }).toMatchObject({
    settled: {
      status: 'rejected',
      reason: { message: expect.stringMatching(/^v0\.1\.0 is tagged and holds no release\.json/u) },
    },
    pushed: [],
  });
});

test('it releases nothing for a push after a finished release', async () => {
  const ctx = await setupTest();

  await ctx.tag();

  ctx.assets.push('release.json');

  const commit = await ctx.pushLater();

  await runImageRelease({ ...ctx.dependencies, commit });

  expect(ctx.pushed).toStrictEqual([]);
});

test('it pushes both images under the version and attaches release.json', async () => {
  const ctx = await setupTest();

  await ctx.tag();

  await runImageRelease(ctx.dependencies);

  expect({ pushed: ctx.pushed, assets: ctx.assets }).toStrictEqual({
    pushed: ['ghcr.io/zgeoff/stickybeak:0.1.0', 'ghcr.io/zgeoff/stickybeak-machine:0.1.0'],
    assets: ['release.json'],
  });
});

test('it finishes a release that stopped halfway and keeps the published digest', async () => {
  const ctx = await setupTest();

  await ctx.tag();

  ctx.failing.add('ghcr.io/zgeoff/stickybeak-machine:0.1.0');

  const stopped = await toSettledResult(runImageRelease(ctx.dependencies));

  expect(stopped.status).toBe('rejected');

  ctx.failing.clear();

  await runImageRelease(ctx.dependencies);

  expect({ pushed: ctx.pushed, manifest: await ctx.readManifest() }).toMatchObject({
    pushed: ['ghcr.io/zgeoff/stickybeak:0.1.0', 'ghcr.io/zgeoff/stickybeak-machine:0.1.0'],
    manifest: {
      images: { server: `ghcr.io/zgeoff/stickybeak:0.1.0@sha256:${'1'.repeat(64)}` },
      sandboxImages: {
        machine: `ghcr.io/zgeoff/stickybeak-machine:0.1.0@sha256:${'2'.repeat(64)}`,
      },
    },
  });
});

test.each([
  { title: 'another commit', revision: 'b'.repeat(40) },
  { title: 'no commit', revision: null },
])('it refuses a published image that names $title, and attaches nothing', async (row) => {
  const ctx = await setupTest();

  await ctx.tag();

  const published = { digest: `sha256:${'9'.repeat(64)}`, revision: row.revision };

  ctx.tags.set('ghcr.io/zgeoff/stickybeak:0.1.0', published);

  const stopped = await toSettledResult(runImageRelease(ctx.dependencies));

  expect({
    status: stopped.status,
    pushed: ctx.pushed,
    assets: ctx.assets,
    published: ctx.tags.get('ghcr.io/zgeoff/stickybeak:0.1.0'),
  }).toStrictEqual({ status: 'rejected', pushed: [], assets: [], published });
});

test('it changes nothing once the release holds release.json', async () => {
  const ctx = await setupTest();

  await ctx.tag();

  ctx.assets.push('release.json');

  await runImageRelease(ctx.dependencies);

  expect({ pushed: ctx.pushed, assets: ctx.assets }).toStrictEqual({
    pushed: [],
    assets: ['release.json'],
  });
});
