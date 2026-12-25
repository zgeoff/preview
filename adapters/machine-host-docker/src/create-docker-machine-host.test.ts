import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { createDockerMachineHost } from './create-docker-machine-host.ts';
import type { DockerMachineHostOptions } from './create-docker-machine-host.ts';
import { createFakeDocker } from './test-utils/create-fake-docker.ts';
import { readCommand } from './test-utils/read-command.ts';

function setupTest(options: Partial<DockerMachineHostOptions> = {}) {
  const docker = createFakeDocker();
  const clock = createFakeClock({ startMs: 0 });
  let port = 21_000;

  const machines = createDockerMachineHost({
    deployment: 'allotment',
    maxAwake: 2,
    secrets: {},
    spawn: docker.spawn,
    clock,
    readFreePort: () => {
      port += 1;

      return Promise.resolve(port);
    },
    ...options,
  });

  const spec = { name: 'greenhouse-k3f9x2', port: 8080, secrets: [] };

  return { machines, docker, clock, spec };
}

test("it gives a machine a URL on the machine's name and its host port", async () => {
  const ctx = setupTest();

  const ensured = await ctx.machines.ensure(ctx.spec);

  expect(ensured).toStrictEqual({
    kind: 'awake',
    machine: {
      name: 'greenhouse-k3f9x2',
      state: 'awake',
      url: 'http://greenhouse-k3f9x2.localhost:21001',
      lastRequestAt: null,
    },
  });
});

test('it says there is no disk when Docker has no space left for a volume', async () => {
  const ctx = setupTest();

  ctx.docker.failOnce('volume create', 'write /var/lib/docker: no space left on device');

  const ensured = await ctx.machines.ensure(ctx.spec);

  expect(ensured).toStrictEqual({ kind: 'no-room', of: 'disk' });
});

test.each([
  ['ensure', 'create'],
  ['ensure', 'pull'],
])('it answers unknown when %s waits 60 seconds on docker %s', async (_call, words) => {
  const ctx = setupTest();

  if (words === 'pull') {
    ctx.docker.failOnce('image inspect', 'No such image');
  }

  ctx.docker.hang(words);

  const ensuring = ctx.machines.ensure(ctx.spec);

  await waitFor(() => {
    expect(ctx.docker.calls.map((call) => call[0])).toContain(words);
  });

  ctx.clock.advance(60_000);

  const ensured = await ensuring;

  expect(ensured).toStrictEqual({ kind: 'unknown' });
});

test('it answers unknown to each ensure that comes while a slow pull is on its way', async () => {
  const ctx = setupTest();

  ctx.docker.failOnce('image inspect', 'No such image');
  ctx.docker.failOnce('image inspect', 'No such image');
  ctx.docker.hang('pull');

  const first = ctx.machines.ensure(ctx.spec);

  await waitFor(() => {
    expect(ctx.docker.calls.map((call) => call[0])).toContain('pull');
  });

  ctx.clock.advance(60_000);

  await first;

  const second = ctx.machines.ensure(ctx.spec);

  await waitFor(() => {
    expect(ctx.docker.calls.filter((call) => call[0] === 'image')).toHaveLength(2);
  });

  ctx.clock.advance(60_000);

  const ensured = await second;

  expect({
    ensured,
    pulls: ctx.docker.calls.filter((call) => call[0] === 'pull').length,
  }).toStrictEqual({ ensured: { kind: 'unknown' }, pulls: 1 });
});

test.each(['list', 'sleep', 'remove'] as const)(
  'it throws when %s waits 60 seconds on Docker, and kills the process',
  async (call) => {
    const ctx = setupTest();

    ctx.docker.hang('volume ls');

    const pending = call === 'list' ? ctx.machines.list() : ctx.machines[call](ctx.spec.name);
    const calling = toSettledResult<unknown>(pending);

    await waitFor(() => {
      expect(ctx.docker.calls).toHaveLength(1);
    });

    ctx.clock.advance(60_000);

    const settled = await calling;

    expect({ settled, kills: ctx.docker.countKills() }).toMatchObject({
      settled: { status: 'rejected', reason: { name: 'TimeLimitError' } },
      kills: 1,
    });
  },
);

test('it throws when the start of run waits 60 seconds on Docker', async () => {
  const ctx = setupTest();

  ctx.docker.hang('volume ls');

  const running = toSettledResult(ctx.machines.run(ctx.spec.name, { argv: ['true'] }));

  await waitFor(() => {
    expect(ctx.docker.calls.map((call) => call[0])).toContain('volume');
  });

  ctx.clock.advance(60_000);

  const settled = await running;

  expect(settled).toMatchObject({ status: 'rejected', reason: { name: 'TimeLimitError' } });
});

test('it gives a machine a new container after a sleep passed its limit', async () => {
  const ctx = setupTest();

  await ctx.machines.ensure(ctx.spec);

  ctx.docker.hang('stop');

  const sleeping = toSettledResult(ctx.machines.sleep(ctx.spec.name));

  await waitFor(() => {
    expect(ctx.docker.calls.at(-1)?.[0]).toBe('stop');
  });

  ctx.clock.advance(60_000);

  await sleeping;

  ctx.docker.heal();

  await ctx.machines.ensure(ctx.spec);

  // a late stop of the first container now hits nothing
  expect([...ctx.docker.containers.keys()]).toStrictEqual(['container-2']);
});

test('it keeps the host port when it replaces the container for another port', async () => {
  const ctx = setupTest();

  const first = await ctx.machines.ensure(ctx.spec);
  const second = await ctx.machines.ensure({ ...ctx.spec, port: 9090 });

  expect({
    second,
    published: ctx.docker.calls.findLast((call) => call[0] === 'create'),
  }).toMatchObject({
    second: first,
    published: expect.arrayContaining(['127.0.0.1:21001:9090']),
  });
});

test('it picks another port when the first one of a new machine is taken', async () => {
  const ctx = setupTest();

  ctx.docker.failOnce('start', 'Bind for 127.0.0.1:21001 failed: port is already allocated');

  const ensured = await ctx.machines.ensure(ctx.spec);

  expect(ensured).toMatchObject({
    machine: { url: 'http://greenhouse-k3f9x2.localhost:21002' },
  });
});

test('it never moves a machine to another port, though something took its own', async () => {
  const ctx = setupTest();

  await ctx.machines.ensure(ctx.spec);
  await ctx.machines.sleep(ctx.spec.name);

  ctx.docker.failOnce('start', 'Bind for 127.0.0.1:21001 failed: port is already allocated');

  const waking = ctx.machines.ensure(ctx.spec);

  await expect(waking).rejects.toThrow('port is already allocated');
});

test('it counts a machine that is starting toward maxAwake', async () => {
  const ctx = setupTest({ maxAwake: 1 });

  const ensured = await Promise.all([
    ctx.machines.ensure(ctx.spec),
    ctx.machines.ensure({ ...ctx.spec, name: 'kiln-p00002' }),
  ]);

  expect(ensured.map((result) => result.kind).toSorted()).toStrictEqual(['awake', 'no-room']);
});

test("it passes a secret's value in the environment of docker, and never on its command line", async () => {
  const valueFile = join(createTempDir('secret').path, 'mail');

  await Bun.write(valueFile, 'kiln-key-123\n');

  const ctx = setupTest({ secrets: { mail: { variable: 'MAIL_API_KEY', valueFile } } });
  const spec = { ...ctx.spec, secrets: ['mail'] };

  await ctx.machines.ensure(spec);

  const running = await ctx.machines.run(spec.name, { argv: ['env'] });

  await readCommand(running);

  const ran = ctx.docker.specs.at(-1);

  invariant(ran !== undefined);

  expect({
    env: ran.env,
    isOnCommandLine: ctx.docker.calls.flat().join(' ').includes('kiln-key-123'),
  }).toStrictEqual({ env: { MAIL_API_KEY: 'kiln-key-123' }, isOnCommandLine: false });
});
