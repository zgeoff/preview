import { expect, test } from 'bun:test';
import { createOpenAPISnapshot } from './create-openapi-snapshot.ts';

test('it matches the committed openapi.json', async () => {
  const committed: unknown = await Bun.file(new URL('../openapi.json', import.meta.url)).json();
  const text = await createOpenAPISnapshot();

  const built: unknown = JSON.parse(text);

  expect(built, 'run `bun scripts/write-openapi-snapshot.ts`').toStrictEqual(committed);
});
