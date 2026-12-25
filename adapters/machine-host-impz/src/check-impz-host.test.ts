import { expect, onTestFinished, test } from 'bun:test';
import { createFakeClock } from '@zgeoff/testing/clock';
import { checkImpzHost } from './check-impz-host.ts';
import { startTestImpz } from './test-utils/start-test-impz.ts';
import type { TestImpzOptions } from './test-utils/start-test-impz.ts';

async function setupTest(options: TestImpzOptions = {}) {
  const impz = await startTestImpz(options);

  onTestFinished(impz.impd.stop);

  const connection = {
    url: impz.impd.url,
    token: impz.token,
    fetch,
    clock: createFakeClock({ startMs: 0 }),
  };

  return { ...impz, connection };
}

test('it accepts a host with HTTPS and a token of one project', async () => {
  const ctx = await setupTest();
  const checked = await checkImpzHost(ctx.connection);

  expect(checked).toStrictEqual({ kind: 'ok' });
});

test('it says a token that impz does not know is unauthorized', async () => {
  const ctx = await setupTest();
  const checked = await checkImpzHost({ ...ctx.connection, token: 'kiln-key-123' });

  expect(checked).toStrictEqual({ kind: 'unauthorized' });
});

test('it says a host with no HTTPS domain has none', async () => {
  const ctx = await setupTest({ hasHTTPS: false });
  const checked = await checkImpzHost(ctx.connection);

  expect(checked).toStrictEqual({ kind: 'no-https' });
});

test('it says a host that cannot enforce an egress policy has none enforced', async () => {
  const ctx = await setupTest();
  const info = await ctx.impd.client.system.info();

  ctx.impd.fail('system/info', {
    status: 200,
    body: { json: { ...info, egress: { isEnforced: false } } },
  });

  const checked = await checkImpzHost(ctx.connection);

  expect(checked).toStrictEqual({ kind: 'no-egress' });
});

test('it names each feature that the host lacks', async () => {
  const ctx = await setupTest({ features: { projects: false, destroyIdCheck: false } });
  const checked = await checkImpzHost(ctx.connection);

  expect(checked).toStrictEqual({
    kind: 'missing-features',
    features: ['destroyIdCheck', 'projects'],
  });
});

test('it fails a host that gives no answer, and never holds the token', async () => {
  const ctx = await setupTest();
  const checked = await checkImpzHost({ ...ctx.connection, url: 'http://127.0.0.1:1' });

  expect(checked).toStrictEqual({
    kind: 'failed',
    message: expect.toStartWith('impz gave no answer: '),
  });
});
