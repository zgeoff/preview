import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { buildMockPreviewRecord } from '@stickybeak/previews/test-utils';
import { toSettledResult } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { createPreviewStore } from './create-preview-store.ts';
import { migratePreviewDatabase } from './migrate-preview-database.ts';

async function setupTest() {
  const sqlite = new Database(':memory:');

  const migrated = await migratePreviewDatabase(sqlite);

  invariant(migrated.kind === 'migrated');

  return { db: migrated.db, store: createPreviewStore(migrated.db) };
}

test('it refuses a change of a preview that writes no event', async () => {
  const ctx = await setupTest();

  await ctx.store.insert(buildMockPreviewRecord());

  const change = ctx.db.updateTable('previews').set({ comment: 'unlogged' }).execute();

  const settled = await toSettledResult(change);

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: { message: 'FOREIGN KEY constraint failed' },
  });
});
