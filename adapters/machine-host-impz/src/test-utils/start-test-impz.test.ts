import { expect, onTestFinished, test } from 'bun:test';
import { createImpClient } from '@impz/client';
import { toSettledResult } from '@zgeoff/std';
import { startTestImpz } from './start-test-impz.ts';

test('it gives a token that may not create an imp outside the previews project', async () => {
  const impz = await startTestImpz();

  onTestFinished(impz.impd.stop);

  const client = createImpClient({ url: impz.impd.url, token: impz.token });

  const settled = await toSettledResult(
    client.imps.create({ name: 'kiln', project: 'orchard', image: 'machine' }),
  );

  expect(settled).toMatchObject({ status: 'rejected', reason: { code: 'FORBIDDEN' } });
});
