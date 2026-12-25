import { expect, test } from 'bun:test';
import { createTestApp } from './create-test-app.ts';

test('it installs an App with its key file on a fake GitHub that answers its fetch', async () => {
  const ctx = await createTestApp();

  ctx.github.repos.seed({ fullName: 'acme/kiln', private: true });

  const response = await ctx.fetch('https://api.github.com/repos/acme/kiln', {});
  const key = await Bun.file(ctx.appKeyFile).text();

  expect({ status: response.status, seen: ctx.github.requests.length, key }).toStrictEqual({
    status: 404,
    seen: 1,
    key: expect.stringContaining('PRIVATE KEY'),
  });
});
