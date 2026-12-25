import { expect, test } from 'bun:test';
import { toSettledResult } from '@zgeoff/std';
import { createFakePreviewStore } from './create-fake-preview-store.ts';
import { previewStoreContract } from './preview-store-contract.ts';

test.each(previewStoreContract)('it %s', async (_name, check) => {
  await check(() => Promise.resolve(createFakePreviewStore()));
});

test('it throws from each update after its updates start to fail', async () => {
  const store = createFakePreviewStore();

  store.failUpdates();

  const updating = store.update('pv_p00001', { lastUsedAtMs: 0 });

  const settled = await toSettledResult(updating);

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringContaining('the disk is full') },
  });
});
