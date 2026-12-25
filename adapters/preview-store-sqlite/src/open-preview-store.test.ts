import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { buildMockPreviewRecord, previewStoreContract } from '@stickybeak/previews/test-utils';
import { createTempDir } from '@zgeoff/testing/fs';
import { run } from '@zgeoff/testing/process';
import invariant from 'tiny-invariant';
import { openPreviewStore } from './open-preview-store.ts';

function setupTest() {
  const directory = createTempDir('preview-store');

  return { path: join(directory.path, 'data', 'stickybeak.db') };
}

test.each(previewStoreContract)('it %s', async (_name, check) => {
  const ctx = setupTest();

  await check(async () => {
    const opened = await openPreviewStore(ctx.path);

    invariant(opened.kind === 'open');

    return opened.store;
  });
});

test('it keeps its records over a close and an open', async () => {
  const ctx = setupTest();

  const first = await openPreviewStore(ctx.path);

  invariant(first.kind === 'open');

  await first.store.insert(buildMockPreviewRecord());
  await first.close();

  const second = await openPreviewStore(ctx.path);

  invariant(second.kind === 'open');

  const read = await second.store.read('pv_k3f9x2');

  expect(read).toStrictEqual(buildMockPreviewRecord());
});

test('it refuses a second open of a database in use', async () => {
  const ctx = setupTest();

  await openPreviewStore(ctx.path);

  const second = await openPreviewStore(ctx.path);

  expect(second).toStrictEqual({ kind: 'locked' });
});

test('it holds the database after the caller drops its handle', async () => {
  const ctx = setupTest();

  await openPreviewStore(ctx.path);

  // without a reference of its own, this collection closes the database and frees the lock
  await Promise.resolve();

  Bun.gc(true);

  const second = await openPreviewStore(ctx.path);

  expect(second).toStrictEqual({ kind: 'locked' });
});

test('it refuses an open from a second process', async () => {
  const ctx = setupTest();

  await openPreviewStore(ctx.path);

  const script = `import { openPreviewStore } from '${join(import.meta.dir, 'open-preview-store.ts')}';
const opened = await openPreviewStore(process.argv[1]);
console.log(opened.kind);`;

  const second = await run(['bun', '--eval', script, ctx.path]);

  expect(second).toMatchObject({ stdout: 'locked\n', exitCode: 0 });
});
