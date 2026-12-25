import { expect, test } from 'bun:test';
import { createTempDir } from '@zgeoff/testing/fs';
import { buildTarArchive } from './build-tar-archive.ts';

test('it builds a gzipped tar that tar lists', async () => {
  const folder = createTempDir('built-tar');
  const bytes = buildTarArchive([{ name: 'top/a' }, { name: 'top/b', type: '2', target: 'a' }]);
  const tar = Bun.spawn(['tar', '-tz'], { stdin: new Blob([bytes]), cwd: folder.path });

  const listed = await new Response(tar.stdout).text();

  expect(listed).toBe('top/a\ntop/b\n');
});

test('it gives an entry the content that tar reads back', async () => {
  const folder = createTempDir('built-tar');
  const bytes = buildTarArchive([{ name: 'top/a', content: 'glaze' }, { name: 'top/b' }]);
  const tar = Bun.spawn(['tar', '-xzO'], { stdin: new Blob([bytes]), cwd: folder.path });

  const content = await new Response(tar.stdout).text();

  expect(content).toBe('glaze');
});
