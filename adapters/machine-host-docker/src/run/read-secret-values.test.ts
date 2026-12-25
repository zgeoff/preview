import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { readSecretValues } from './read-secret-values.ts';

test('#readSecretValues keeps a variable that has the name of an object property', async () => {
  const valueFile = join(createTempDir('secret').path, 'mail');

  await Bun.write(valueFile, 'kiln-key-123\n');

  const values = await readSecretValues({ mail: { variable: '__proto__', valueFile } }, ['mail']);

  expect(Object.entries(values)).toStrictEqual([['__proto__', 'kiln-key-123']]);
});
