import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import type { MachineSpec } from '@stickybeak/previews';
import { machineHostContract } from '@stickybeak/previews/test-utils';
import { systemClock, toSettledResult } from '@zgeoff/std';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { readFreePort } from './cli/read-free-port.ts';
import { spawnProcess } from './cli/spawn-process.ts';
import { createDockerMachineHost } from './create-docker-machine-host.ts';
import type { DockerMachineHostOptions } from './create-docker-machine-host.ts';
import { createDeploymentName } from './test-utils/create-deployment-name.ts';
import { readCommand } from './test-utils/read-command.ts';
import { readDocker } from './test-utils/read-docker.ts';
import { startDockerProxy } from './test-utils/start-docker-proxy.ts';

function setupTest(options: Partial<DockerMachineHostOptions> = {}) {
  const config: DockerMachineHostOptions = {
    deployment: createDeploymentName(),
    maxAwake: 2,
    secrets: {},
    spawn: spawnProcess,
    clock: systemClock,
    readFreePort,
    ...options,
  };

  const spec: MachineSpec = { name: 'greenhouse-k3f9x2', port: 8080, secrets: [] };

  const readContainerIDs = () =>
    readDocker([
      'ps',
      '--all',
      '--quiet',
      '--filter',
      `label=stickybeak.deployment=${config.deployment}`,
    ]);

  return { machines: createDockerMachineHost(config), config, spec, readContainerIDs };
}

test.each(machineHostContract)('it %s', async (_name, check) => {
  await check(() => Promise.resolve(setupTest()));
});

test('it gives a machine a Docker daemon with Compose and tar', async () => {
  const ctx = setupTest();

  await ctx.machines.ensure(ctx.spec);

  const ranRunning = await ctx.machines.run(ctx.spec.name, {
    argv: [
      'sh',
      '-c',
      'docker info > /dev/null && docker compose version > /dev/null && tar --version',
    ],
  });

  const ran = await readCommand(ranRunning);

  expect(ran).toMatchObject({ exitCode: 0 });
});

test('it keeps the URL and the disk through a sleep and a change of port', async () => {
  const ctx = setupTest();

  const first = await ctx.machines.ensure(ctx.spec);

  const setUp = await ctx.machines.run(ctx.spec.name, {
    argv: ['sh', '-c', 'echo fern > /srv/note && docker volume create kept'],
  });

  await readCommand(setUp);

  await ctx.machines.sleep(ctx.spec.name);

  const second = await ctx.machines.ensure({ ...ctx.spec, port: 9090 });

  const readRunning = await ctx.machines.run(ctx.spec.name, {
    argv: ['sh', '-c', 'cat /srv/note && docker volume ls --quiet'],
  });

  const read = await readCommand(readRunning);

  const published = await readDocker([
    'port',
    `stickybeak.${ctx.config.deployment}.${ctx.spec.name}`,
  ]);

  invariant(first.kind === 'awake');

  expect({ second, stdout: read.stdout, published }).toStrictEqual({
    second: first,
    stdout: 'fern\nkept\n',
    published: `9090/tcp -> 127.0.0.1:${new URL(first.machine.url).port}\n`,
  });
});

test('it stops an aborted command inside the machine, its children too', async () => {
  const ctx = setupTest();

  await ctx.machines.ensure(ctx.spec);

  const stop = new AbortController();

  const running = await ctx.machines.run(ctx.spec.name, {
    argv: ['sh', '-c', 'sleep 300 & env -i setsid sleep 302 & echo started; sleep 301'],
    signal: stop.signal,
  });

  invariant(running.kind === 'started');

  const output = running.output[Symbol.asyncIterator]();

  await output.next();

  stop.abort();

  const exitCode = await running.exitCode;

  const leftRunning = await ctx.machines.run(ctx.spec.name, {
    argv: ['sh', '-c', 'ps -o args | grep -c "^sleep 30"'],
  });

  const left = await readCommand(leftRunning);

  expect({ exitCode, left: left.stdout }).toStrictEqual({ exitCode: null, left: '0\n' });
});

test('it stops a command whose connection dropped, and gives no exit code', async () => {
  const proxy = await startDockerProxy();

  onTestFinished(proxy.stop);

  const ctx = setupTest({
    spawn: (spec) => spawnProcess({ ...spec, env: { ...spec.env, DOCKER_HOST: proxy.host } }),
  });

  await ctx.machines.ensure(ctx.spec);

  const running = await ctx.machines.run(ctx.spec.name, {
    argv: ['sh', '-c', 'echo started; sleep 301'],
  });

  invariant(running.kind === 'started');

  await running.output[Symbol.asyncIterator]().next();

  proxy.cut();

  const exitCode = await running.exitCode;

  const leftRunning = await ctx.machines.run(ctx.spec.name, {
    argv: ['sh', '-c', 'ps -o args | grep -c "^sleep 301"'],
  });

  const left = await readCommand(leftRunning);

  expect({ exitCode, left: left.stdout }).toStrictEqual({ exitCode: null, left: '0\n' });
});

test.each([
  ['exits with 7', 'echo fern; echo moss >&2; exit 7', 7],
  ['a signal ends', 'echo fern; echo moss >&2; kill -9 $$', 137],
])('it gives the output and the exit code of a command that %s', async (_how, script, exitCode) => {
  const ctx = setupTest();

  await ctx.machines.ensure(ctx.spec);

  const running = await ctx.machines.run(ctx.spec.name, { argv: ['sh', '-c', script] });
  const ran = await readCommand(running);

  expect(ran).toStrictEqual({ stdout: 'fern\n', stderr: 'moss\n', exitCode });
});

test('it leaves no record of an exit code in the machine', async () => {
  const ctx = setupTest();

  await ctx.machines.ensure(ctx.spec);

  for (const word of ['true', 'false']) {
    const running = await ctx.machines.run(ctx.spec.name, { argv: [word] });

    await readCommand(running);
  }

  const listRunning = await ctx.machines.run(ctx.spec.name, { argv: ['ls', '/dev/shm'] });
  const listed = await readCommand(listRunning);

  expect(listed.stdout).toBe('');
});

test('it keeps the container when another command removes the group of a stopped one', async () => {
  const ctx = setupTest();

  await ctx.machines.ensure(ctx.spec);

  const before = await ctx.readContainerIDs();

  const stop = new AbortController();
  const stopSweep = new AbortController();

  const sweeping = await ctx.machines.run(ctx.spec.name, {
    argv: [
      'sh',
      '-c',
      'echo started; while :; do rmdir /sys/fs/cgroup/stickybeak-* 2> /dev/null; done',
    ],
    signal: stopSweep.signal,
  });

  const running = await ctx.machines.run(ctx.spec.name, {
    argv: ['sh', '-c', 'echo started; sleep 300'],
    signal: stop.signal,
  });

  invariant(sweeping.kind === 'started' && running.kind === 'started');

  await sweeping.output[Symbol.asyncIterator]().next();
  await running.output[Symbol.asyncIterator]().next();

  stop.abort();

  await running.exitCode;

  stopSweep.abort();

  await sweeping.exitCode;

  await ctx.machines.ensure(ctx.spec);

  const after = await ctx.readContainerIDs();

  expect(after).toBe(before);
});

test('it replaces the container of a stopped command when no stop marker can be written', async () => {
  const ctx = setupTest();

  await ctx.machines.ensure(ctx.spec);

  const before = await ctx.readContainerIDs();

  const stop = new AbortController();

  const running = await ctx.machines.run(ctx.spec.name, {
    argv: ['sh', '-c', 'mount -t tmpfs -o ro tmpfs /tmp && echo started && sleep 300'],
    signal: stop.signal,
  });

  invariant(running.kind === 'started');

  await running.output[Symbol.asyncIterator]().next();

  stop.abort();

  await running.exitCode;

  await ctx.machines.ensure(ctx.spec);

  const after = await ctx.readContainerIDs();

  expect(after).not.toBe(before);
});

test('it gives no exit code to a command whose machine went to sleep under it', async () => {
  const ctx = setupTest();

  await ctx.machines.ensure(ctx.spec);

  const running = await ctx.machines.run(ctx.spec.name, {
    argv: ['sh', '-c', 'echo started; sleep 300'],
  });

  invariant(running.kind === 'started');

  await running.output[Symbol.asyncIterator]().next();
  await ctx.machines.sleep(ctx.spec.name);

  const exitCode = await running.exitCode;

  expect(exitCode).toBeNull();
});

test('it leaves no cgroup of a command that has ended', async () => {
  const ctx = setupTest();

  await ctx.machines.ensure(ctx.spec);

  for (const word of ['fern', 'moss']) {
    const running = await ctx.machines.run(ctx.spec.name, { argv: ['echo', word] });

    await readCommand(running);
  }

  const countRunning = await ctx.machines.run(ctx.spec.name, {
    argv: ['sh', '-c', 'ls -d /sys/fs/cgroup/stickybeak-* | wc -l'],
  });

  const counted = await readCommand(countRunning);

  // the one that counts
  expect(counted.stdout).toBe('1\n');
});

test('it streams stdin to a command', async () => {
  const ctx = setupTest();

  await ctx.machines.ensure(ctx.spec);

  const stdin = new Response('a'.repeat(3_000_000)).body;

  invariant(stdin !== null);

  const ranRunning = await ctx.machines.run(ctx.spec.name, { argv: ['wc', '-c'], stdin });
  const ran = await readCommand(ranRunning);

  expect(ran).toStrictEqual({ stdout: '3000000\n', stderr: '', exitCode: 0 });
});

test('it ends a command whose input failed with that error', async () => {
  const ctx = setupTest();

  await ctx.machines.ensure(ctx.spec);

  const stdin = new ReadableStream<Uint8Array>({
    pull: (controller) => {
      controller.error(new Error('the download broke'));
    },
  });

  const running = await ctx.machines.run(ctx.spec.name, {
    argv: ['sh', '-c', 'cat > /dev/null && touch /srv/whole'],
    stdin,
  });

  const read = readCommand(running);

  const settled = await toSettledResult(read);

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringContaining('the download broke') },
  });

  const afterRunning = await ctx.machines.run(ctx.spec.name, { argv: ['ls', '/srv'] });
  const after = await readCommand(afterRunning);

  expect(after.stdout).toBe('');
});

test("it puts a secret's value in a command's environment and in nothing Docker records", async () => {
  const valueFile = join(createTempDir('secret').path, 'mail');

  await Bun.write(valueFile, 'kiln-key-123\n');

  const ctx = setupTest({ secrets: { mail: { variable: 'MAIL_API_KEY', valueFile } } });
  const spec = { ...ctx.spec, secrets: ['mail'] };

  await ctx.machines.ensure(spec);

  const ranRunning = await ctx.machines.run(spec.name, {
    argv: ['sh', '-c', 'echo "$MAIL_API_KEY"'],
  });

  const ran = await readCommand(ranRunning);

  const recorded = await readDocker([
    'container',
    'inspect',
    `stickybeak.${ctx.config.deployment}.${spec.name}`,
  ]);

  expect({ stdout: ran.stdout, isRecorded: recorded.includes('kiln-key-123') }).toStrictEqual({
    stdout: 'kiln-key-123\n',
    isRecorded: false,
  });
});

test('it lists and removes only the machines of its own deployment', async () => {
  const ctx = setupTest();
  const other = setupTest();

  await ctx.machines.ensure(ctx.spec);
  await other.machines.sleep(ctx.spec.name);
  await other.machines.remove(ctx.spec.name);

  const listed = await other.machines.list();
  const own = await ctx.machines.list();

  expect({ listed, own }).toMatchObject({
    listed: [],
    own: [{ name: ctx.spec.name, state: 'awake' }],
  });
});

test('it has no room for one machine more than maxAwake', async () => {
  const ctx = setupTest({ maxAwake: 1 });

  await ctx.machines.ensure(ctx.spec);

  const second = await ctx.machines.ensure({ ...ctx.spec, name: 'kiln-p00002' });

  expect(second).toStrictEqual({ kind: 'no-room', of: 'memory' });
});

test('it picks another port for a new machine when something took the first', async () => {
  const taken = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('taken') });
  const ports: number[] = [];

  const ctx = setupTest({
    readFreePort: async (excluded) => {
      const port = ports.length === 0 ? taken.port : await readFreePort(excluded);

      invariant(port !== undefined);

      ports.push(port);

      return port;
    },
  });

  const ensured = await ctx.machines.ensure(ctx.spec);

  await taken.stop(true);

  expect(ensured).toMatchObject({
    kind: 'awake',
    machine: { url: `http://${ctx.spec.name}.localhost:${ports.at(-1)}` },
  });
});

test('it keeps a machine listed whose container is gone, and removes its volumes', async () => {
  const ctx = setupTest();

  await ctx.machines.ensure(ctx.spec);

  await readDocker([
    'rm',
    '--force',
    '--volumes',
    `stickybeak.${ctx.config.deployment}.${ctx.spec.name}`,
  ]);

  const listed = await ctx.machines.list();

  await ctx.machines.remove(ctx.spec.name);

  const volumes = await readDocker([
    'volume',
    'ls',
    '--quiet',
    '--filter',
    `label=stickybeak.deployment=${ctx.config.deployment}`,
  ]);

  expect({ listed, volumes }).toMatchObject({ listed: [{ state: 'asleep' }], volumes: '' });
});

test('it throws when the Docker daemon does not run', async () => {
  const missing = join(createTempDir('no-daemon').path, 'docker.sock');

  const ctx = setupTest({
    spawn: (spec) => spawnProcess({ ...spec, env: { DOCKER_HOST: `unix://${missing}` } }),
  });

  const listing = ctx.machines.list();

  const settled = await toSettledResult(listing);

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringContaining('docker volume ls failed') },
  });
});
