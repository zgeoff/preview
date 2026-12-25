import { expect, test } from 'bun:test';
import { symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { toSettledResult } from '@zgeoff/std';
import { createTempDir } from '@zgeoff/testing/fs';
import { createGitRepo, readGitEnv, runGit } from '@zgeoff/testing/git';
import { buildTarArchive } from '../test-utils/build-tar-archive.ts';
import { createCheckedArchive } from './create-checked-archive.ts';

test.each([
  ['an absolute path', [{ name: '/etc/passwd' }]],
  ['a path that climbs out', [{ name: 'top/../../passwd' }]],
  ['an absolute symbolic link', [{ name: 'top/a', type: '2', target: '/etc/passwd' }]],
  ['a symbolic link that climbs out', [{ name: 'top/web/a', type: '2', target: '../../x' }]],
  [
    'a symbolic link that leaves through another one',
    [
      { name: 'top/x/s', type: '2', target: '..' },
      { name: 'top/t', type: '2', target: 'x/s/..' },
    ],
  ],
  [
    'an entry below a symbolic link',
    [{ name: 'top/a', type: '2', target: 'web' }, { name: 'top/a/file' }],
  ],
  ['a hard link that climbs out', [{ name: 'top/a', type: '1', target: 'top/../../x' }]],
  ['a device', [{ name: 'top/a', type: '3' }]],
])('it fails the read of %s', async (_title, entries) => {
  const source = new Blob([buildTarArchive(entries)]).stream();
  const read = new Response(createCheckedArchive(source)).arrayBuffer();

  const settled = await toSettledResult(read);

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringContaining('the source archive') },
  });
});

test.each([
  [
    'comes first',
    [
      { name: 'top/alias', type: '2', target: 'folder/nested' },
      { name: 'top/link', type: '2', target: 'alias/../../file' },
    ],
  ],
  [
    'comes later',
    [
      { name: 'top/link', type: '2', target: 'alias/../../file' },
      { name: 'top/alias', type: '2', target: 'folder/nested' },
    ],
  ],
])('it passes a link that stays inside through another link that %s', async (_title, links) => {
  const bytes = buildTarArchive([{ name: 'top/folder/nested/a' }, { name: 'top/file' }, ...links]);
  const checked = createCheckedArchive(new Blob([bytes]).stream());

  const read = await new Response(checked).bytes();

  expect(read).toStrictEqual(new Uint8Array(bytes));
});

test.each([
  [[{ name: '/fixture-name' }], 'the source archive holds a path that leaves the repo'],
  [
    [{ name: 'top/fixture-name', type: '3' }],
    'the source archive holds an entry of a kind no repo has',
  ],
  [
    [{ name: 'top/fixture-name', type: '2', target: '/x' }],
    'the source archive holds a symbolic link that leaves the repo',
  ],
  [
    [
      { name: 'top/x/s', type: '2', target: '..' },
      { name: 'top/fixture-name', type: '2', target: 'x/s/..' },
    ],
    'the source archive holds a symbolic link that leaves the repo',
  ],
  [
    [{ name: 'top/fixture-name', type: '2', target: 'web' }, { name: 'top/fixture-name/file' }],
    'the source archive writes through a symbolic link',
  ],
  [
    [{ name: 'top/fixture-name', type: '1', target: '/x' }],
    'the source archive holds a hard link that leaves the repo',
  ],
])('it names no entry of the archive in its error for %j', async (entries, message) => {
  const source = new Blob([buildTarArchive(entries)]).stream();
  const read = new Response(createCheckedArchive(source)).arrayBuffer();

  const settled = await toSettledResult(read);

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringMatching(new RegExp(`^${message}$`, 'u')) },
  });
});

test.each([
  ['a word', '12 size=abc\n'],
  ['below zero', '14 size=-1024\n'],
  ['a fraction', '12 size=1.5\n'],
  ['empty', '8 size=\n'],
  ['in another notation', '12 size=0x8\n'],
  ['over the largest safe integer', '25 size=9007199254740992\n'],
])('it fails the read of an archive whose pax size is %s', async (_title, content) => {
  const bytes = buildTarArchive([{ name: 'pax', type: 'x', content }, { name: 'top/a' }]);

  const read = new Response(createCheckedArchive(new Blob([bytes]).stream())).arrayBuffer();

  const settled = await toSettledResult(read);

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: { message: 'the source archive holds a description that is not of a tar' },
  });
});

test('it passes an archive whose pax size is a whole number', async () => {
  const bytes = buildTarArchive([
    { name: 'pax', type: 'x', content: '10 size=5\n' },
    { name: 'top/a', content: 'glaze' },
  ]);

  const checked = createCheckedArchive(new Blob([bytes]).stream());

  const read = await new Response(checked).bytes();

  expect(read).toStrictEqual(new Uint8Array(bytes));
});

test('it passes on no byte of a chunk that holds a bad entry', async () => {
  const bytes = buildTarArchive([{ name: '/etc/passwd' }]);
  const reader = createCheckedArchive(new Blob([bytes]).stream()).getReader();

  const settled = await toSettledResult(reader.read());

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringContaining('a path that leaves the repo') },
  });
});

test('it passes on no byte of an archive whose one link leaves the repo', async () => {
  const bytes = buildTarArchive([{ name: 'top/a', type: '2', target: '/etc/passwd' }]);
  const reader = createCheckedArchive(new Blob([bytes]).stream()).getReader();

  const settled = await toSettledResult(reader.read());

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringContaining('a symbolic link that leaves the repo') },
  });
});

test('it passes on no last chunk before the links that go through each other are checked', async () => {
  const bytes = buildTarArchive([
    { name: 'top/x/s', type: '2', target: '..' },
    { name: 'top/t', type: '2', target: 'x/s/..' },
  ]);

  const reader = createCheckedArchive(new Blob([bytes]).stream()).getReader();

  const settled = await toSettledResult(reader.read());

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringContaining('a symbolic link that leaves the repo') },
  });
});

test('it fails the read of a tar that ends inside its gzip', async () => {
  const bytes = buildTarArchive([{ name: 'top/a' }]);

  const source = new Blob([bytes.subarray(0, -12)]).stream();
  const read = new Response(createCheckedArchive(source)).arrayBuffer();

  const settled = await toSettledResult(read);

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringContaining('the source archive') },
  });
});

test('it passes through unchanged what git writes, with long names and links that stay inside', async () => {
  const home = createTempDir('git-home');
  const env = readGitEnv(home.path);
  const long = `${'deep-folder-name/'.repeat(8)}${'n'.repeat(120)}.txt`;

  const repo = await createGitRepo(env, [
    { message: 'init', files: { [long]: 'x', 'shared/a.txt': 'a' } },
  ]);

  await symlink('../shared/a.txt', join(repo.path, 'shared', 'self'));
  await symlink('shared', join(repo.path, 'link'));
  await runGit(repo.path, env, ['add', '--all']);
  await runGit(repo.path, env, ['commit', '--message', 'add files']);

  const file = join(createTempDir('archive').path, 'source.tar.gz');

  await runGit(repo.path, env, [
    'archive',
    '--format=tar.gz',
    '--prefix=acme-greenhouse-1234567/',
    `--output=${file}`,
    'HEAD',
  ]);

  const bytes = await Bun.file(file).bytes();

  const checked = createCheckedArchive(new Blob([bytes]).stream());

  const read = await new Response(checked).arrayBuffer();

  expect(new Uint8Array(read)).toStrictEqual(bytes);
});
