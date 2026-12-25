import { expect, test } from 'bun:test';
import { delimiter } from 'node:path';
import { updateEnv } from '@zgeoff/testing';
import { createStubBin } from '@zgeoff/testing/bin';
import { createTempDir } from '@zgeoff/testing/fs';
import { buildGitHubReleases } from './build-github-releases.ts';

function setupTest() {
  const bin = createTempDir('gh-bin').path;

  updateEnv('PATH', `${bin}${delimiter}${process.env['PATH'] ?? ''}`);

  return { bin, releases: buildGitHubReleases() };
}

test('it names only the assets that the release holds whole', async () => {
  const ctx = setupTest();

  createStubBin(ctx.bin, 'gh', {
    answers: [
      {
        args: ['release', 'view', 'v0.1.0'],
        stdout: JSON.stringify({
          assets: [
            { name: 'notes.txt', state: 'uploaded' },
            { name: 'release.json', state: 'starter' },
          ],
        }),
      },
    ],
  });

  const names = await ctx.releases.readAssetNames('v0.1.0');

  expect(names).toStrictEqual(['notes.txt']);
});

test('it uploads over the empty asset that a cut off upload left', async () => {
  const ctx = setupTest();

  // gh refuses a name the release holds, whatever the asset's state, unless told to clobber it
  const gh = createStubBin(ctx.bin, 'gh', {
    script: `#!/bin/sh
case "$*" in
  *--clobber*) exit 0 ;;
  *) echo 'asset under the same name already exists: [release.json]' >&2; exit 1 ;;
esac
`,
  });

  await ctx.releases.writeAsset('v0.1.0', '/tmp/release.json');

  expect(Array.from(gh.readCalls(), (call) => call.argv)).toStrictEqual([
    ['release', 'upload', 'v0.1.0', '/tmp/release.json', '--clobber'],
  ]);
});
