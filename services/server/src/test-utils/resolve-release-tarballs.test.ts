import { expect, test } from 'bun:test';
import { updateEnv } from '@zgeoff/testing';
import { resolveReleaseTarballs } from './resolve-release-tarballs.ts';

test('it returns the tarballs that PACKED and TARBALLS name, and packs none', async () => {
  updateEnv('PACKED', '[{"file":"apps/cli/glaze-1.2.3.tgz","version":"1.2.3"}]');
  updateEnv('TARBALLS', '/tmp/glaze-tarballs');

  const tarballs = await resolveReleaseTarballs('/tmp/glaze-repo');

  expect(tarballs).toStrictEqual({
    folder: '/tmp/glaze-tarballs',
    packed: [{ file: 'apps/cli/glaze-1.2.3.tgz', version: '1.2.3' }],
  });
});
