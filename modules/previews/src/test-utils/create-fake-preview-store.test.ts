import { test } from 'bun:test';
import { createFakePreviewStore } from './create-fake-preview-store.ts';
import { previewStoreContract } from './preview-store-contract.ts';

test.each(previewStoreContract)('it %s', async (_name, check) => {
  await check(() => Promise.resolve(createFakePreviewStore()));
});
