import { expect, onTestFinished, test } from 'bun:test';
import { createHmac } from 'node:crypto';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { startListener } from '../start-listener.ts';
import { createWebhookHandler } from './create-webhook-handler.ts';

// The handler on a listener of its own, because the limits are about how a body arrives.
function setupTest() {
  const clock = createFakeClock();
  const read: string[] = [];

  const listener = startListener({
    listen: '127.0.0.1:0',
    handle: createWebhookHandler({
      secret: 'kiln-secret',
      repos: [{ name: 'acme/*' }],
      clock,
      readRepo: (repo) => {
        read.push(repo);
      },
    }),
    log: () => {},
  });

  onTestFinished(() => listener.stop(true));

  const send = async (body: string | ReadableStream<Uint8Array>, signature: string) => {
    const response = await fetch(`${listener.url.origin}/webhook`, {
      method: 'POST',
      headers: { 'x-hub-signature-256': signature },
      body,
    });

    return response.status;
  };

  const secret = 'kiln-secret';

  const sign = (body: string) =>
    `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

  return { clock, read, listener, send, sign };
}

test('it asks for a read of the repo that a signed delivery names', async () => {
  const ctx = setupTest();
  const body = JSON.stringify({ action: 'closed', repository: { full_name: 'acme/kiln' } });

  const status = await ctx.send(body, ctx.sign(body));

  expect({ status, read: ctx.read }).toStrictEqual({ status: 202, read: ['acme/kiln'] });
});

test('it asks for the read under the name the poll reads, however the delivery spells it', async () => {
  const ctx = setupTest();
  const body = JSON.stringify({ repository: { full_name: 'Acme/kiln' } });

  await ctx.send(body, ctx.sign(body));

  expect(ctx.read).toStrictEqual(['acme/kiln']);
});

test.each([
  ['a repo that the config does not allow', '{"repository":{"full_name":"globex/reactor"}}', 202],
  ['a delivery that names no repo', '{"zen":"Keep it simple."}', 202],
  ['a body that is not JSON', 'not json', 400],
])('it asks for no read on %s', async (_title, body, expected) => {
  const ctx = setupTest();

  const status = await ctx.send(body, ctx.sign(body));

  expect({ status, read: ctx.read }).toStrictEqual({ status: expected, read: [] });
});

test.each([
  ['', 401],
  ['sha256=00', 401],
  [`sha256=${'0'.repeat(64)}`, 401],
])('it refuses the signature %p before it reads the body', async (signature, expected) => {
  const ctx = setupTest();

  const status = await ctx.send('not json', signature);

  expect(status).toBe(expected);
});

test('it refuses a body over 1 MiB that says its length', async () => {
  const ctx = setupTest();
  const body = 'x'.repeat(1024 * 1024 + 1);

  const status = await ctx.send(body, ctx.sign(body));

  expect(status).toBe(413);
});

test('it refuses a body over 1 MiB that gives no length, before its end', async () => {
  const ctx = setupTest();

  const body = new ReadableStream<Uint8Array>({
    start: (controller) => {
      controller.enqueue(new Uint8Array(1024 * 1024 + 1));
    },
  });

  const status = await ctx.send(body, 'sha256=00');

  expect(status).toBe(413);
});

test('it refuses a body that takes over 10 seconds to arrive', async () => {
  const ctx = setupTest();

  const body = new ReadableStream<Uint8Array>({
    start: (controller) => {
      controller.enqueue(new Uint8Array(1));
    },
  });

  const status = ctx.send(body, 'sha256=00');

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  ctx.clock.advance(10_000);

  const answered = await status;

  expect(answered).toBe(408);
});

test.each([
  ['GET', '/webhook'],
  ['POST', '/rpc/previews/list'],
  ['GET', '/health'],
])('it serves nothing but POST /webhook, so %s %s is not found', async (method, path) => {
  const ctx = setupTest();

  const response = await fetch(`${ctx.listener.url.origin}${path}`, { method });

  expect(response.status).toBe(404);
});
