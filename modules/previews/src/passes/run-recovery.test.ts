import { expect, test } from 'bun:test';
import { createTestPreviews } from '../test-utils/create-test-previews.ts';
import { seedPreview } from '../test-utils/seed-preview.ts';

test('it ends each preview whose repo the config no longer allows', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const restarted = ctx.createRestarted({ repos: [] });

  await restarted.recover();

  const read = await restarted.read(seeded.id);
  const machines = await ctx.machines.list();

  expect({ read, machines }).toMatchObject({
    read: { preview: { status: 'ended' } },
    machines: [],
  });
});

test('it applies changed secrets to the machine and puts it to sleep', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const restarted = ctx.createRestarted({ repos: [{ name: 'acme/greenhouse' }] });

  await restarted.recover();

  const read = await restarted.read(seeded.id);
  const record = await ctx.store.read(seeded.id);

  expect({ read, secrets: record?.secrets, spec: ctx.machines.specs.at(-1) }).toMatchObject({
    read: { preview: { status: 'asleep' } },
    secrets: [],
    spec: { secrets: [] },
  });
});

test('it leaves a preview with unchanged secrets as it is', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const restarted = ctx.createRestarted();

  await restarted.recover();

  const read = await restarted.read(seeded.id);

  expect({ read, ensures: ctx.machines.specs.length }).toMatchObject({
    read: { preview: { status: 'ready' } },
    ensures: 1,
  });
});
