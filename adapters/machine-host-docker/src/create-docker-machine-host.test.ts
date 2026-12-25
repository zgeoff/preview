import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { createTempDir } from '@zgeoff/testing/fs';
import { run } from '@zgeoff/testing/process';
import invariant from 'tiny-invariant';
import { createDockerMachineHost } from './create-docker-machine-host.ts';
import type { DockerMachineHostOptions } from './create-docker-machine-host.ts';
import { createFakeDocker } from './test-utils/create-fake-docker.ts';
import type { FakeDocker } from './test-utils/create-fake-docker.ts';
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

  ctx.docker.failOnce(
    'start',
    'Error response from daemon: Bind for 127.0.0.1:21001 failed: port is already allocated',
  );

  const ensured = await ctx.machines.ensure(ctx.spec);

  expect(ensured).toMatchObject({
    machine: { url: 'http://greenhouse-k3f9x2.localhost:21002' },
  });
});

test('it never moves a machine to another port, though something took its own', async () => {
  const ctx = setupTest();

  await ctx.machines.ensure(ctx.spec);
  await ctx.machines.sleep(ctx.spec.name);

  ctx.docker.failOnce(
    'start',
    'Error response from daemon: Bind for 127.0.0.1:21001 failed: port is already allocated',
  );

  const waking = ctx.machines.ensure(ctx.spec);

  const settled = await toSettledResult(waking);

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringContaining('port is already allocated') },
  });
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

  const ran = ctx.docker.specs.find((candidate) => candidate.env !== undefined);

  invariant(ran !== undefined);

  expect({
    env: ran.env,
    isOnCommandLine: ctx.docker.calls.flat().join(' ').includes('kiln-key-123'),
  }).toStrictEqual({ env: { MAIL_API_KEY: 'kiln-key-123' }, isOnCommandLine: false });
});

test('it answers the start of run within 60 seconds when a secret file never answers', async () => {
  const valueFile = join(createTempDir('secret').path, 'mail');

  await run(['mkfifo', valueFile]);

  // a writer that ends the read, so no test leaves it open
  onTestFinished(() => Bun.write(valueFile, ''));

  const ctx = setupTest({ secrets: { mail: { variable: 'MAIL_API_KEY', valueFile } } });
  const spec = { ...ctx.spec, secrets: ['mail'] };

  await ctx.machines.ensure(spec);

  const running = toSettledResult(ctx.machines.run(spec.name, { argv: ['true'] }));

  // the run has found the daemon, and reads the secret next
  await waitFor(() => {
    expect(ctx.docker.calls.filter((call) => call[0] === 'exec')).toHaveLength(2);
  });

  ctx.clock.advance(60_000);

  const settled = await running;

  expect(settled).toMatchObject({ status: 'rejected', reason: { name: 'TimeLimitError' } });
});

test('it stops the command in the machine when the local docker exec ends on its own', async () => {
  const ctx = setupTest();

  await ctx.machines.ensure(ctx.spec);

  ctx.docker.dropOnce('exec --env');

  const running = await ctx.machines.run(ctx.spec.name, { argv: ['true'] });
  const ran = await readCommand(running);

  expect({ exitCode: ran.exitCode, last: ctx.docker.calls.at(-1) }).toMatchObject({
    exitCode: null,
    last: [
      'exec',
      'container-1',
      'sh',
      '-c',
      expect.stringContaining('cgroup.kill'),
      'sh',
      expect.toBeString(),
    ],
  });
});

test('it stops the command when Docker cannot say whether its machine still runs', async () => {
  const ctx = setupTest();

  await ctx.machines.ensure(ctx.spec);

  ctx.docker.failOnce('exec --env', 'error during connect', 1);

  const running = await ctx.machines.run(ctx.spec.name, { argv: ['true'] });

  ctx.docker.failOnce('container inspect', 'error during connect');

  const ran = await readCommand(running);

  expect({ exitCode: ran.exitCode, last: ctx.docker.calls.at(-1)?.[0] }).toStrictEqual({
    exitCode: null,
    last: 'exec',
  });
});

test.each([0, 1])(
  'it stops the command when docker exec exits %i and the command left no exit code',
  async (code) => {
    const ctx = setupTest();

    await ctx.machines.ensure(ctx.spec);

    ctx.docker.failOnce('exec --env', '', code);

    const running = await ctx.machines.run(ctx.spec.name, { argv: ['true'] });
    const ran = await readCommand(running);

    expect({ exitCode: ran.exitCode, last: ctx.docker.calls.at(-1) }).toMatchObject({
      exitCode: null,
      last: [
        'exec',
        'container-1',
        'sh',
        '-c',
        expect.stringContaining('cgroup.kill'),
        'sh',
        expect.toBeString(),
      ],
    });
  },
);

test.each([1, 137, 143])(
  'it reports exit code %i of a command whose machine stayed up',
  async (code) => {
    const ctx = setupTest();

    await ctx.machines.ensure(ctx.spec);

    ctx.docker.endOnce(code);

    const running = await ctx.machines.run(ctx.spec.name, { argv: ['sh', '-c', `exit ${code}`] });
    const ran = await readCommand(running);

    expect(ran.exitCode).toBe(code);
  },
);

test('it keeps a rebuilt machine when an earlier volume removal lands late', async () => {
  const ctx = setupTest();

  await ctx.machines.ensure(ctx.spec);

  const land = ctx.docker.holdOnce('volume rm stickybeak.allotment.greenhouse-k3f9x2.data');
  const removing = toSettledResult(ctx.machines.remove(ctx.spec.name));

  await waitFor(() => {
    expect(ctx.docker.calls.at(-1)?.[1]).toBe('rm');
  });

  ctx.clock.advance(60_000);

  await removing;

  await ctx.machines.ensure(ctx.spec);

  land();

  const listed = await ctx.machines.list();

  expect(listed).toMatchObject([{ name: ctx.spec.name, state: 'awake' }]);
});

test('it keeps the slot of a machine whose start got no answer', async () => {
  const ctx = setupTest({ maxAwake: 1 });

  ctx.docker.holdOnce('start');

  const first = ctx.machines.ensure(ctx.spec);

  await waitFor(() => {
    expect(ctx.docker.calls.at(-1)?.[0]).toBe('start');
  });

  ctx.clock.advance(60_000);

  await first;

  const second = await ctx.machines.ensure({ ...ctx.spec, name: 'kiln-p00002' });

  expect(second).toStrictEqual({ kind: 'no-room', of: 'memory' });
});

test.each(['ensure', 'remove'] as const)(
  'it frees the slot of an unanswered start once a later %s of the machine ends',
  async (call) => {
    const ctx = setupTest({ maxAwake: 1 });

    ctx.docker.holdOnce('start');

    const first = ctx.machines.ensure(ctx.spec);

    await waitFor(() => {
      expect(ctx.docker.calls.at(-1)?.[0]).toBe('start');
    });

    ctx.clock.advance(60_000);

    await first;
    await (call === 'ensure' ? ctx.machines.ensure(ctx.spec) : ctx.machines.remove(ctx.spec.name));

    await ctx.machines.sleep(ctx.spec.name);

    const second = await ctx.machines.ensure({ ...ctx.spec, name: 'kiln-p00002' });

    expect(second.kind).toBe('awake');
  },
);

test('it leaves nothing behind when every port of a new machine is taken', async () => {
  const ctx = setupTest();

  for (let attempt = 0; attempt < 5; attempt += 1) {
    ctx.docker.failOnce('start', 'Error response from daemon: port is already allocated');
  }

  const ensuring = toSettledResult(ctx.machines.ensure(ctx.spec));

  const settled = await ensuring;

  expect({
    status: settled.status,
    volumes: [...ctx.docker.volumes.keys()],
    containers: [...ctx.docker.containers.keys()],
  }).toStrictEqual({ status: 'rejected', volumes: [], containers: [] });
});

test('it leaves no volume behind when the second try of a new machine finds no port', async () => {
  let lookups = 0;

  const ctx = setupTest({
    readFreePort: () => {
      lookups += 1;

      return lookups === 1
        ? Promise.resolve(21_001)
        : Promise.reject(new Error('found no free port'));
    },
  });

  ctx.docker.failOnce('start', 'Error response from daemon: port is already allocated');

  await toSettledResult(ctx.machines.ensure(ctx.spec));

  expect([...ctx.docker.volumes.keys()]).toStrictEqual([]);
});

test.each(['data', 'source'])(
  'it refuses a %s volume by its name that is not its own',
  async (role) => {
    const ctx = setupTest();
    const name = `stickybeak.allotment.greenhouse-k3f9x2.${role}`;

    ctx.docker.volumes.set(name, { Name: name, Labels: {} });

    const ensuring = ctx.machines.ensure(ctx.spec);

    const settled = await toSettledResult(ensuring);

    expect(settled).toMatchObject({
      status: 'rejected',
      reason: { message: expect.stringContaining(`the volume ${name} belongs to something else`) },
    });
  },
);

test('it finds no machine to run in while the registry is down', async () => {
  const ctx = setupTest();

  ctx.docker.failOnce('image inspect', 'No such image');
  ctx.docker.failOnce('pull', 'registry offline');

  const running = await ctx.machines.run(ctx.spec.name, { argv: ['true'] });

  expect(running).toStrictEqual({ kind: 'not-found' });
});

test('it frees the slot of an unanswered start once a sleep stops the machine it started', async () => {
  const ctx = setupTest({ maxAwake: 1 });
  const land = ctx.docker.holdOnce('start');
  const first = ctx.machines.ensure(ctx.spec);

  await waitFor(() => {
    expect(ctx.docker.calls.at(-1)?.[0]).toBe('start');
  });

  ctx.clock.advance(60_000);

  await first;

  land();

  await ctx.machines.sleep(ctx.spec.name);

  const second = await ctx.machines.ensure({ ...ctx.spec, name: 'kiln-p00002' });

  expect(second.kind).toBe('awake');
});

test('it keeps the slot of an unanswered start when a later ensure cannot remove the container', async () => {
  const ctx = setupTest({ maxAwake: 1 });

  ctx.docker.holdOnce('start');

  const first = ctx.machines.ensure(ctx.spec);

  await waitFor(() => {
    expect(ctx.docker.calls.at(-1)?.[0]).toBe('start');
  });

  ctx.clock.advance(60_000);

  await first;

  ctx.docker.failOnce('rm', 'Error response from daemon: device or resource busy');

  await toSettledResult(ctx.machines.ensure({ ...ctx.spec, port: 9090 }));

  const other = await ctx.machines.ensure({ ...ctx.spec, name: 'kiln-p00002' });

  expect(other).toStrictEqual({ kind: 'no-room', of: 'memory' });
});

test.each([
  [
    'loses its connection',
    (docker: FakeDocker) => {
      docker.failOnce('start', 'error during connect: Post "http://docker/start": EOF');
    },
  ],
  [
    'dies without an exit code',
    (docker: FakeDocker) => {
      docker.dropOnce('start');
    },
  ],
])('it answers unknown and keeps the slot when docker start %s', async (_how, breakStart) => {
  const ctx = setupTest({ maxAwake: 1 });

  breakStart(ctx.docker);

  const ensured = await toSettledResult(ctx.machines.ensure(ctx.spec));
  const other = await ctx.machines.ensure({ ...ctx.spec, name: 'kiln-p00002' });

  expect({ ensured, other }).toStrictEqual({
    ensured: { status: 'fulfilled', value: { kind: 'unknown' } },
    other: { kind: 'no-room', of: 'memory' },
  });
});

test('it frees the slot of a start that the daemon refused', async () => {
  const ctx = setupTest({ maxAwake: 1 });

  ctx.docker.failOnce('start', 'Error response from daemon: OCI runtime create failed');

  await toSettledResult(ctx.machines.ensure(ctx.spec));

  const other = await ctx.machines.ensure({ ...ctx.spec, name: 'kiln-p00002' });

  expect(other.kind).toBe('awake');
});

test('it frees the slot of an unanswered start that never landed once the machine sleeps', async () => {
  const ctx = setupTest({ maxAwake: 1 });

  ctx.docker.holdOnce('start');

  const first = ctx.machines.ensure(ctx.spec);

  await waitFor(() => {
    expect(ctx.docker.calls.at(-1)?.[0]).toBe('start');
  });

  ctx.clock.advance(60_000);

  await first;

  await ctx.machines.sleep(ctx.spec.name);

  const other = await ctx.machines.ensure({ ...ctx.spec, name: 'kiln-p00002' });

  expect(other.kind).toBe('awake');
});
