import { expect, test } from 'bun:test';
import { createTestPreviews } from '../test-utils/create-test-previews.ts';
import { seedPreview } from '../test-utils/seed-preview.ts';
import { seedPullRequest } from '../test-utils/seed-pull-request.ts';

test('it records the end and deletes the machine', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);
  const ended = await ctx.previews.end(seeded.id);
  const again = await ctx.previews.end(seeded.id);

  expect({ ended, again, removed: ctx.machines.removed }).toMatchObject({
    ended: { preview: { status: 'ended' } },
    again: { preview: { status: 'ended' } },
    removed: [seeded.machineName],
  });
});

test('it ends a preview whose machine cannot be deleted, and deletes it on a later sweep', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setRemoveFailure(true);

  const ended = await ctx.previews.end(seeded.id);

  ctx.machines.setRemoveFailure(false);

  await ctx.previews.removeOrphanMachines();

  expect({ ended, removed: ctx.machines.removed }).toMatchObject({
    ended: { preview: { status: 'ended' } },
    removed: [seeded.machineName],
  });
});

test('it asks the host to delete no machine for a preview that never had one', async () => {
  const ctx = createTestPreviews();

  seedPullRequest(ctx);

  await ctx.previews.syncPullRequests('acme/greenhouse');
  await ctx.previews.end('pv_p00001');

  expect(ctx.machines.removed).toStrictEqual([]);
});
