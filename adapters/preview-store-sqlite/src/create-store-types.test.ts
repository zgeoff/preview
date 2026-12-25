import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { createStoreTypes } from './create-store-types.ts';

test('it keeps the committed row types in step with the migrations', async () => {
  const committed = await Bun.file(join(import.meta.dir, 'types.ts')).text();
  const generated = await createStoreTypes();

  expect(committed).toBe(generated);
});
