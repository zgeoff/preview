import { expect, test } from 'bun:test';
import { createTempDir, writeTreeFiles } from '@zgeoff/testing/fs';
import { readThirdPartyNotices } from './read-third-party-notices.ts';

test('it lists the licence of each installed package in the bundle once, by name', async () => {
  const root = createTempDir('notices').path;

  await writeTreeFiles(root, {
    'node_modules/.bun/trowel@2.0.0/node_modules/trowel/package.json':
      '{"name":"trowel","version":"2.0.0"}',
    'node_modules/.bun/trowel@2.0.0/node_modules/trowel/LICENSE': 'Trowel licence\n',
    'node_modules/@shed/rake/package.json': '{"name":"@shed/rake","version":"1.0.0"}',
    'node_modules/@shed/rake/LICENCE.md': 'Rake licence\n',
  });

  const notices = await readThirdPartyNotices(
    [
      'libs/contract/src/index.ts',
      'node_modules/.bun/trowel@2.0.0/node_modules/trowel/index.js',
      'node_modules/.bun/trowel@2.0.0/node_modules/trowel/dig.js',
      'node_modules/@shed/rake/index.js',
    ],
    root,
  );

  expect(notices).toBe(
    'This bundle holds code from these packages.\n\n## @shed/rake@1.0.0\n\nRake licence\n\n## trowel@2.0.0\n\nTrowel licence\n',
  );
});

test('it rejects a package that ships no licence file', async () => {
  const root = createTempDir('notices').path;

  await writeTreeFiles(root, {
    'node_modules/trowel/package.json': '{"name":"trowel","version":"2.0.0"}',
  });

  const notices = readThirdPartyNotices(['node_modules/trowel/index.js'], root);

  expect(notices).rejects.toThrowWithMessage(Error, /no licence file/u);
});
