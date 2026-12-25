import { expect, test } from 'bun:test';
import { createTestPreviews } from './create-test-previews.ts';
import { seedPreview } from './seed-preview.ts';

test('it seeds a preview whose first deploy has ended', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);
  const record = await ctx.store.read(seeded.id);

  expect(record).toMatchObject({
    commit: seeded.commit,
    machineName: seeded.machineName,
    work: null,
    stackCommit: seeded.commit,
  });
});

test('it applies the Compose text it is given', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx, 'services: { api: {} }');
  const record = await ctx.store.read(seeded.id);

  expect(record?.app?.services).toStrictEqual(['api']);
});
