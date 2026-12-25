import { expect, onTestFinished, test } from 'bun:test';
import { machineHostContract } from '@stickybeak/previews/test-utils';
import { isRecord, toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { createImpzMachineHost } from './create-impz-machine-host.ts';
import { readRunning } from './test-utils/read-running.ts';
import { startTestImpz } from './test-utils/start-test-impz.ts';
import type { Fetch, ImpzMachineHostOptions } from './types.ts';

async function setupTest(options: Partial<ImpzMachineHostOptions> = {}) {
  const impz = await startTestImpz();

  onTestFinished(impz.impd.stop);

  const clock = createFakeClock({ startMs: 0 });

  // every message that a command's WebSocket sent
  const sent: string[] = [];

  // a path here loses the answer to its next call, after impz has done the work
  const lost = new Set<string>();

  const send: Fetch = async (url, init) => {
    const answer = await fetch(url, init);

    if (lost.delete(new URL(url).pathname)) {
      await answer.body?.cancel();

      throw new TypeError('the socket closed');
    }

    return answer;
  };

  let ids = 0;

  // the next socket hears nothing from impz, such as that its command started
  const mute = { next: false };

  const machines = createImpzMachineHost({
    createID: () => {
      ids += 1;

      return `id-${ids}`;
    },
    url: impz.impd.url,
    token: impz.token,
    fetch: send,
    clock,
    openSocket: (url) => {
      const socket = new WebSocket(url);

      const write = socket.send.bind(socket);

      if (mute.next) {
        mute.next = false;

        socket.addEventListener('message', (event) => {
          event.stopImmediatePropagation();
        });
      }

      socket.send = (data) => {
        if (typeof data === 'string') {
          sent.push(data);
        }

        write(data);
      };

      return socket;
    },
    project: 'previews',
    image: 'machine',
    memoryMiB: 1024,
    maxMemoryMiB: 2048,
    secrets: {
      mail: { impzSecret: 'mail-key' },
      paint: { impzSecret: 'paint-key' },
      seeds: { impzSecret: 'seed-key' },
    },
    ...options,
  });

  const spec = { name: 'greenhouse-k3f9x2', port: 8080, secrets: [] };

  return { ...impz, machines, clock, spec, sent, lost, mute };
}

test.each(machineHostContract)('it %s', async (_name, check) => {
  await check(setupTest);
});

test('it makes a machine as a public imp of the project with no backup and no network', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);

  const created = ctx.impd.calls.find((call) => call.procedure === 'imps/create');

  expect(created?.input).toStrictEqual({
    name: 'greenhouse-k3f9x2',
    project: 'previews',
    image: 'machine',
    httpPort: 8080,
    memoryMib: 1024,
    maxMemoryMib: 2048,
    policy: { mode: 'public' },
    backup: false,
    retryKey: expect.any(String),
  });
});

test('it takes the key of a create and the ID of a command from its ID source', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);

  const running = await ctx.machines.run(ctx.spec.name, { argv: ['true'] });

  await readRunning(running);

  const created = ctx.impd.calls.find((call) => call.procedure === 'imps/create');
  const started = ctx.sent.findLast((message) => message.includes('"type":"start"'));

  expect({ created: created?.input, started }).toMatchObject({
    created: { retryKey: 'id-1' },
    started: expect.stringMatching(/"sh","id-\d+","true"\]/u),
  });
});

test('it gives the HTTPS URL that impz reports', async () => {
  const ctx = await setupTest();
  const ensured = await ctx.machines.ensure(ctx.spec);

  expect(ensured).toStrictEqual({
    kind: 'awake',
    machine: {
      name: 'greenhouse-k3f9x2',
      state: 'awake',
      url: 'https://greenhouse-k3f9x2--previews.impz.example.com',
      lastRequestAt: null,
    },
  });
});

test('it lists no imp of another project that the token can see', async () => {
  const ctx = await setupTest();

  await ctx.impd.client.imps.create({ name: 'seedbed', project: 'orchard', image: 'machine' });
  await ctx.machines.ensure(ctx.spec);

  const listed = await ctx.machines.list();

  expect(listed.map((machine) => machine.name)).toStrictEqual(['greenhouse-k3f9x2']);
});

test('it gives the time of the last request to a machine', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);

  const imp = await ctx.impd.client.imps.get({ name: 'previews/greenhouse-k3f9x2' });

  // the pair after the data says which field holds a date
  ctx.impd.fail('imps/list', {
    status: 200,
    body: {
      json: [{ ...imp, lastRequestAt: '2026-01-05T09:00:00.000Z' }],
      meta: [['date', 0, 'lastRequestAt']],
    },
  });

  const [listed] = await ctx.machines.list();

  expect(listed?.lastRequestAt).toBe('2026-01-05T09:00:00.000Z');
});

test('it moves an imp to another port and keeps the imp and its URL', async () => {
  const ctx = await setupTest();
  const first = await ctx.machines.ensure(ctx.spec);
  const before = await ctx.impd.client.imps.get({ name: 'previews/greenhouse-k3f9x2' });
  const second = await ctx.machines.ensure({ ...ctx.spec, port: 9090 });
  const after = await ctx.impd.client.imps.get({ name: 'previews/greenhouse-k3f9x2' });

  expect({ second, id: after.id, port: after.httpPort }).toStrictEqual({
    second: first,
    id: before.id,
    port: 9090,
  });
});

test('it brings the grants of an imp to the secrets of the spec', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure({ ...ctx.spec, secrets: ['mail'] });
  await ctx.machines.ensure({ ...ctx.spec, secrets: ['paint'] });

  const granted = await ctx.impd.client.grants.listNames({ name: 'previews/greenhouse-k3f9x2' });

  expect(granted).toStrictEqual(['paint-key']);
});

test("it throws impz's refusal of a grant that the token may not make, without the token", async () => {
  const ctx = await setupTest();
  const settled = await toSettledResult(ctx.machines.ensure({ ...ctx.spec, secrets: ['seeds'] }));

  invariant(settled.status === 'rejected' && settled.reason instanceof Error);

  expect({
    name: settled.reason.name,
    message: settled.reason.message,
    hasToken: settled.reason.message.includes(ctx.token),
  }).toStrictEqual({
    name: 'ImpzError',
    message: expect.toStartWith('impz refused: FORBIDDEN: '),
    hasToken: false,
  });
});

test('it wakes a sleeping imp, and restarts one in error', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);
  await ctx.machines.sleep(ctx.spec.name);

  const woken = await ctx.machines.ensure(ctx.spec);

  const wake = ctx.impd.calls.findLast((call) => call.procedure === 'imps/wake');

  expect({ woken: woken.kind, input: wake?.input }).toStrictEqual({
    woken: 'awake',
    input: { name: 'previews/greenhouse-k3f9x2', restartError: true },
  });
});

test('it answers awake only once the Docker daemon answers in the machine', async () => {
  const ctx = await setupTest();

  ctx.guest.setDaemonDown(1);

  const ensuring = ctx.machines.ensure(ctx.spec);

  // the wait between 2 looks at the daemon
  await waitFor(() => {
    expect(ctx.clock.delays).toContain(500);
  });

  ctx.clock.advance(500);

  const ensured = await ensuring;

  expect(ensured.kind).toBe('awake');
});

test('it answers unknown when a create outlasts 60 seconds, and waits on for it next time', async () => {
  const ctx = await setupTest();

  const stalled = ctx.impd.stall('operations/wait');
  const ensuring = ctx.machines.ensure(ctx.spec);

  await waitFor(() => {
    expect(ctx.impd.calls.map((call) => call.procedure)).toContain('operations/wait');
  });

  ctx.clock.advance(60_000);

  const first = await ensuring;

  stalled.clear();

  const imp = await ctx.impd.client.imps.get({ name: 'previews/greenhouse-k3f9x2' });

  ctx.impd.fail(
    'imps/get',
    { status: 200, body: { json: { ...imp, state: 'creating' } } },
    { times: 1 },
  );

  const second = await ctx.machines.ensure(ctx.spec);

  expect({
    first,
    second: second.kind,
    creates: ctx.impd.calls.filter((call) => call.procedure === 'imps/create').length,
    hasWaitedOn: ctx.impd.calls.some((call) => call.procedure === 'operations/list'),
  }).toStrictEqual({ first: { kind: 'unknown' }, second: 'awake', creates: 1, hasWaitedOn: true });
});

test('it waits on an imp that is still being made when impz no longer lists its create', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);

  const imp = await ctx.impd.client.imps.get({ name: 'previews/greenhouse-k3f9x2' });

  ctx.impd.fail(
    'imps/get',
    { status: 200, body: { json: { ...imp, state: 'creating' } } },
    { times: 2 },
  );

  // newer operations have pushed the create out of the list
  ctx.impd.fail('operations/list', { status: 200, body: { json: [] } });

  const ensuring = ctx.machines.ensure(ctx.spec);

  await waitFor(() => {
    expect(ctx.clock.delays).toContain(500);
  });

  ctx.clock.advance(500);

  await waitFor(() => {
    expect(ctx.clock.delays.filter((delay) => delay === 500)).toHaveLength(2);
  });

  ctx.clock.advance(500);

  const ensured = await ensuring;

  expect(ensured.kind).toBe('awake');
});

test('it meets the first create after its answer was lost', async () => {
  const ctx = await setupTest();

  ctx.lost.add('/rpc/imps/create');

  const first = await ctx.machines.ensure(ctx.spec);
  const second = await ctx.machines.ensure(ctx.spec);
  const listed = await ctx.machines.list();

  expect({ first, second: second.kind, count: listed.length }).toStrictEqual({
    first: { kind: 'unknown' },
    second: 'awake',
    count: 1,
  });
});

test('it sends the same retry key after a create that got no answer', async () => {
  const ctx = await setupTest();

  ctx.impd.fail('imps/create', { status: 502, body: 'bad gateway' }, { times: 1 });

  const first = await ctx.machines.ensure(ctx.spec);

  await ctx.machines.ensure(ctx.spec);

  const keys = ctx.impd.calls
    .filter((call) => call.procedure === 'imps/create')
    .map((call) => (isRecord(call.input) ? call.input['retryKey'] : null));

  expect({ first, count: keys.length, distinct: new Set(keys).size }).toStrictEqual({
    first: { kind: 'unknown' },
    count: 2,
    distinct: 1,
  });
});

test('it makes a replacement for an imp whose create got no answer, once a later call met it', async () => {
  const ctx = await setupTest();

  ctx.lost.add('/rpc/imps/create');

  await ctx.machines.ensure(ctx.spec);
  await ctx.machines.ensure(ctx.spec);

  // deleted by someone other than the adapter
  await ctx.impd.client.imps.remove({ name: 'previews/greenhouse-k3f9x2' });

  const replaced = await ctx.machines.ensure(ctx.spec);

  expect(replaced.kind).toBe('awake');
});

test('it keeps the retry key when a removal finds no imp, because the create may still land', async () => {
  const ctx = await setupTest();

  ctx.impd.fail('imps/create', { status: 502, body: 'bad gateway' }, { times: 1 });

  await ctx.machines.ensure(ctx.spec);
  await ctx.machines.remove(ctx.spec.name);
  await ctx.machines.ensure(ctx.spec);

  const keys = ctx.impd.calls
    .filter((call) => call.procedure === 'imps/create')
    .map((call) => (isRecord(call.input) ? call.input['retryKey'] : null));

  expect({ count: keys.length, distinct: new Set(keys).size }).toStrictEqual({
    count: 2,
    distinct: 1,
  });
});

test('it makes a replacement for an imp that it removed after its create got no answer', async () => {
  const ctx = await setupTest();

  ctx.lost.add('/rpc/imps/create');

  await ctx.machines.ensure(ctx.spec);
  await ctx.machines.remove(ctx.spec.name);

  const replaced = await ctx.machines.ensure(ctx.spec);

  expect(replaced.kind).toBe('awake');
});

test.each([
  ['RAM_BUDGET_EXCEEDED', 503, 'memory'],
  ['DISK_FULL', 507, 'disk'],
] as const)(
  'it says there is no room when impz refuses a create with %s',
  async (code, status, of) => {
    const ctx = await setupTest();

    ctx.impd.fail('imps/create', { code, status });

    const ensured = await ctx.machines.ensure(ctx.spec);

    expect(ensured).toStrictEqual({ kind: 'no-room', of });
  },
);

test('it says there is no room when the create of an imp fails for want of RAM', async () => {
  // more than the whole RAM budget of the host, which impz finds at the boot
  const ctx = await setupTest({ memoryMiB: 8192, maxMemoryMiB: 8192 });
  const ensured = await ctx.machines.ensure(ctx.spec);

  expect(ensured).toStrictEqual({ kind: 'no-room', of: 'memory' });
});

test('it says there is no room when the create of an imp fails for want of disk', async () => {
  const ctx = await setupTest();

  const error = { code: 'DISK_FULL', message: '' };

  ctx.impd.fail('operations/wait', {
    status: 200,
    body: { json: { id: 'op-1', state: 'failed', revision: 1, steps: [], error } },
  });

  const ensured = await ctx.machines.ensure(ctx.spec);

  expect(ensured).toStrictEqual({ kind: 'no-room', of: 'disk' });
});

test('it throws what it finds wrong after a change, rather than answer unknown', async () => {
  const ctx = await setupTest();

  const urls = { local: 'http://kiln.imp.localhost', https: null };

  ctx.impd.fail('imps/url', { status: 200, body: { json: urls } });

  const settled = await toSettledResult(ctx.machines.ensure(ctx.spec));

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringMatching(/^impz has no HTTPS address/u) },
  });
});

test('it makes a new create after impz refused one', async () => {
  const ctx = await setupTest();

  // impz keeps a retry key for a day, so a second create under it would replay the refusal
  ctx.impd.fail('imps/create', { code: 'RAM_BUDGET_EXCEEDED', status: 503 }, { times: 1 });

  await ctx.machines.ensure(ctx.spec);
  await ctx.machines.ensure(ctx.spec);

  const keys = ctx.impd.calls
    .filter((call) => call.procedure === 'imps/create')
    .map((call) => (isRecord(call.input) ? call.input['retryKey'] : null));

  expect({ count: keys.length, distinct: new Set(keys).size }).toStrictEqual({
    count: 2,
    distinct: 2,
  });
});

test.each([
  ['RAM_BUDGET_EXCEEDED', 503, 'memory'],
  ['DISK_FULL', 507, 'disk'],
] as const)('it says there is no room when a wake meets %s', async (code, status, of) => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);
  await ctx.machines.sleep(ctx.spec.name);

  ctx.impd.fail('imps/wake', { code, status });

  const ensured = await ctx.machines.ensure(ctx.spec);

  expect(ensured).toStrictEqual({ kind: 'no-room', of });
});

test('it answers a lease on an imp as a refused sleep', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);

  await ctx.impd.client.leases.acquire({
    name: 'previews/greenhouse-k3f9x2',
    label: 'watering',
    ttlSeconds: 600,
  });

  const slept = await ctx.machines.sleep(ctx.spec.name);

  expect(slept).toStrictEqual({ kind: 'refused', reason: expect.any(String) });
});

test('it holds an imp awake, in whole seconds', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);
  await ctx.machines.hold(ctx.spec.name, 90_400);

  const holds = ctx.impd.calls.filter((call) => call.procedure === 'imps/hold');

  expect(holds.map((call) => call.input)).toStrictEqual([
    { name: 'previews/greenhouse-k3f9x2', seconds: 91 },
  ]);
});

test('it removes an imp by its name and ID, so never a replacement', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);

  const imp = await ctx.impd.client.imps.get({ name: 'previews/greenhouse-k3f9x2' });

  await ctx.machines.remove(ctx.spec.name);

  const removal = ctx.impd.calls.find((call) => call.procedure === 'imps/remove');

  expect(removal?.input).toStrictEqual({ name: 'previews/greenhouse-k3f9x2', id: imp.id });
});

test('it answers a sleep of a stopped imp as asleep', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);
  await ctx.impd.client.imps.stop({ name: 'previews/greenhouse-k3f9x2' });

  const slept = await ctx.machines.sleep(ctx.spec.name);

  expect(slept).toStrictEqual({ kind: 'asleep' });
});

test('it takes an imp that went during its removal as removed', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);

  ctx.impd.fail('imps/remove', { code: 'NOT_FOUND', status: 404 });

  const removed = await toSettledResult(ctx.machines.remove(ctx.spec.name));

  expect(removed.status).toBe('fulfilled');
});

test('it throws when another imp took the name before the removal', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);

  ctx.impd.fail('imps/remove', { code: 'CONFLICT', status: 409 });

  const settled = await toSettledResult(ctx.machines.remove(ctx.spec.name));

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringMatching(/^impz refused: CONFLICT/u) },
  });
});

test.each([
  ['ensure', 'imps/get'],
  ['list', 'imps/list'],
  ['sleep', 'imps/sleep'],
  ['remove', 'imps/get'],
  ['run', 'grants/listNames'],
] as const)('it throws when %s waits 60 seconds on %s', async (call, procedure) => {
  const ctx = await setupTest();

  ctx.impd.stall(procedure);

  const calls = {
    ensure: () => ctx.machines.ensure(ctx.spec),
    list: () => ctx.machines.list(),
    sleep: () => ctx.machines.sleep(ctx.spec.name),
    remove: () => ctx.machines.remove(ctx.spec.name),
    run: () => ctx.machines.run(ctx.spec.name, { argv: ['true'] }),
  };

  const calling = toSettledResult<unknown>(calls[call]());

  await waitFor(() => {
    expect(ctx.impd.calls.map((made) => made.procedure)).toContain(procedure);
  });

  ctx.clock.advance(60_000);

  const settled = await calling;

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: { name: 'ImpzError', message: expect.stringContaining('within 60 seconds') },
  });
});

test.each([
  [[], undefined, false],
  [['mail'], ['broker'], true],
] as const)(
  "it asks for the broker's variables for a machine with the secrets %j",
  async (secrets, required, hasProxy) => {
    const ctx = await setupTest();

    await ctx.machines.ensure({ ...ctx.spec, secrets });

    const running = await ctx.machines.run(ctx.spec.name, {
      argv: ['true'],
      env: { PREVIEW_COMMIT: 'abc' },
    });

    await readRunning(running);

    // the command's start is the last one that went out
    const start = ctx.sent
      .map((message): unknown => JSON.parse(message))
      .filter((message) => isRecord(message))
      .findLast((message) => message['type'] === 'start');

    const ran = ctx.guest.runs.at(-1);

    expect({
      required: start?.['require'],
      commit: ran?.env['PREVIEW_COMMIT'],
      hasProxy: ran?.env['HTTPS_PROXY'] !== undefined,
    }).toStrictEqual({
      required: required === undefined ? undefined : [...required],
      commit: 'abc',
      hasProxy,
    });
  },
);

test.each([
  ['false', 1],
  ['die', null],
])('it gives %s the exit code %p', async (program, exitCode) => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);

  const running = await ctx.machines.run(ctx.spec.name, { argv: [program] });
  const read = await readRunning(running);

  expect(read).toStrictEqual({ output: '', exitCode });
});

test('it streams standard input into a command', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);

  const running = await ctx.machines.run(ctx.spec.name, {
    argv: ['cat'],
    stdin: new Blob(['sow in spring']).stream(),
  });

  const read = await readRunning(running);

  expect(read).toStrictEqual({ output: 'sow in spring', exitCode: 0 });
});

test('it stops the command and ends the output with the error when its input fails', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);

  const stdin = new ReadableStream<Uint8Array>({
    pull: (controller) => {
      controller.error(new Error('the archive broke off'));
    },
  });

  const running = await ctx.machines.run(ctx.spec.name, { argv: ['sleep', '60'], stdin });
  const read = await toSettledResult(readRunning(running));

  expect({ read, stops: ctx.guest.countStops() }).toMatchObject({
    read: { status: 'rejected', reason: { message: 'the archive broke off' } },
    stops: 1,
  });
});

test('it stops a command in the machine when the caller aborts', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);

  const stop = new AbortController();

  const running = await ctx.machines.run(ctx.spec.name, {
    argv: ['sleep', '60'],
    signal: stop.signal,
  });

  stop.abort();

  const read = await readRunning(running);

  expect({ read, stops: ctx.guest.countStops() }).toStrictEqual({
    read: { output: '', exitCode: null },
    stops: 1,
  });
});

test('it stops a command in the machine when its reader leaves', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);

  const running = await ctx.machines.run(ctx.spec.name, { argv: ['sleep', '60'] });

  invariant(running.kind === 'started');

  const reader = running.output[Symbol.asyncIterator]();

  await reader.return?.();

  const exitCode = await running.exitCode;

  expect({ exitCode, stops: ctx.guest.countStops() }).toStrictEqual({ exitCode: null, stops: 1 });
});

test('it stops a command in the machine when its connection drops', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);

  const running = await ctx.machines.run(ctx.spec.name, { argv: ['vanish'] });
  const read = await readRunning(running);

  expect({ read, stops: ctx.guest.countStops() }).toStrictEqual({
    read: { output: '', exitCode: null },
    stops: 1,
  });
});

test('it stops a command whose caller leaves before impz says it started', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);

  const stop = new AbortController();

  ctx.mute.next = true;

  const opening = ctx.machines.run(ctx.spec.name, { argv: ['sleep', '60'], signal: stop.signal });

  await waitFor(() => {
    expect(ctx.guest.runs).toHaveLength(1);
  });

  stop.abort();

  const running = await opening;
  const read = await readRunning(running);

  expect({ read, stops: ctx.guest.countStops() }).toStrictEqual({
    read: { output: '', exitCode: null },
    stops: 1,
  });
});

test('it refuses the next command while a stop for an unstarted one that its caller left fails', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);

  const stop = new AbortController();

  ctx.guest.failStops(true);

  ctx.mute.next = true;

  const opening = ctx.machines.run(ctx.spec.name, { argv: ['sleep', '60'], signal: stop.signal });

  await waitFor(() => {
    expect(ctx.guest.runs).toHaveLength(1);
  });

  stop.abort();

  const running = await opening;
  const read = await readRunning(running);
  const refused = await toSettledResult(ctx.machines.run(ctx.spec.name, { argv: ['true'] }));

  expect({ read, refused }).toMatchObject({
    read: { output: '', exitCode: null },
    refused: { status: 'rejected', reason: { name: 'ImpzError' } },
  });
});

test('it stops a command that impz never says it started', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);

  ctx.mute.next = true;

  const opening = toSettledResult(ctx.machines.run(ctx.spec.name, { argv: ['sleep', '60'] }));

  await waitFor(() => {
    expect(ctx.guest.runs).toHaveLength(1);
  });

  ctx.clock.advance(60_000);

  const opened = await opening;

  await waitFor(() => {
    expect(ctx.guest.countStops()).toBe(1);
  });

  expect(opened.status).toBe('rejected');
});

test('it stops a command whose connection drops before impz says it started', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);

  ctx.mute.next = true;

  const opening = toSettledResult(ctx.machines.run(ctx.spec.name, { argv: ['vanish'] }));

  const opened = await opening;

  await waitFor(() => {
    expect(ctx.guest.countStops()).toBe(1);
  });

  expect(opened.status).toBe('rejected');
});

test('it stops an unstarted command that no stop reached before it runs the next one', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);

  ctx.guest.failStops(true);

  ctx.mute.next = true;

  const opening = toSettledResult(ctx.machines.run(ctx.spec.name, { argv: ['sleep', '60'] }));

  await waitFor(() => {
    expect(ctx.guest.runs).toHaveLength(1);
  });

  ctx.clock.advance(60_000);

  await opening;

  const refused = await toSettledResult(ctx.machines.run(ctx.spec.name, { argv: ['true'] }));

  expect(refused).toMatchObject({ status: 'rejected', reason: { name: 'ImpzError' } });
});

test('it stops a command that no stop reached before it runs the next one', async () => {
  const ctx = await setupTest();

  await ctx.machines.ensure(ctx.spec);

  const stop = new AbortController();

  const running = await ctx.machines.run(ctx.spec.name, {
    argv: ['sleep', '60'],
    signal: stop.signal,
  });

  ctx.guest.failStops(true);
  stop.abort();

  await readRunning(running);

  const refused = await toSettledResult(ctx.machines.run(ctx.spec.name, { argv: ['true'] }));

  ctx.guest.failStops(false);

  const next = await ctx.machines.run(ctx.spec.name, { argv: ['true'] });
  const read = await readRunning(next);

  expect({ refused, read, stops: ctx.guest.countStops() }).toMatchObject({
    refused: { status: 'rejected', reason: { name: 'ImpzError' } },
    read: { exitCode: 0 },
    stops: 3,
  });
});
