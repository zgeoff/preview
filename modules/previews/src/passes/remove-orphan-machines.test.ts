import { expect, test } from 'bun:test';
import { createTestPreviews } from '../test-utils/create-test-previews.ts';
import { seedPreview } from '../test-utils/seed-preview.ts';

test('it deletes a machine that no live preview owns, and no other', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  await ctx.machines.ensure({ name: 'stray-000000', port: 80, secrets: [] });
  await ctx.previews.removeOrphanMachines();

  const machines = await ctx.machines.list();

  expect(machines.map((machine) => machine.name)).toStrictEqual([seeded.machineName]);
});
