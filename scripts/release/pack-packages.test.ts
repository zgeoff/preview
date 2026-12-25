import { expect, test } from 'bun:test';
import { join, resolve } from 'node:path';
import { createTempDir, writeTreeFiles } from '@zgeoff/testing/fs';
import { packPackages } from './pack-packages.ts';

async function setupTest() {
  const root = resolve(import.meta.dir, '../..');
  const tarballs = createTempDir('tarballs').path;

  // what an earlier version's pack left behind, under names that sort before and after the new ones
  await writeTreeFiles(tarballs, {
    'apps/cli/stickybeak-cli-0.0.0.tgz': 'old',
    'services/server/stickybeak-server-9.9.9.tgz': 'old',
    'apps/cli/README': 'not a tarball',
  });

  return { root, tarballs };
}

test('it packs only the current version into a folder that held another', async () => {
  const ctx = await setupTest();
  const packed = await packPackages(ctx.root, ctx.tarballs);

  const held = [...new Bun.Glob('*/*/*.tgz').scanSync(ctx.tarballs)].toSorted();

  expect({ held, listed: Array.from(packed, (entry) => entry.file) }).toStrictEqual({
    held: packed.map((entry) =>
      join(entry.folder, `stickybeak-${entry.folder.split('/')[1]}-${entry.version}.tgz`),
    ),
    listed: held,
  });
});
