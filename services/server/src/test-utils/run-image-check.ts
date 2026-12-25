// Builds both images, pushes neither, and starts the server image against stub hosts. CI runs it on
// every push to main, so a broken Dockerfile shows before a release does.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { $ } from 'bun';
import { startStubHosts } from './start-stub-hosts.ts';

const root = resolve(import.meta.dir, '../../../..');
const serverImage = 'stickybeak-check:server';
const healthLimitMs = 60_000;

await $`docker build --file ${join(root, 'services/server/Dockerfile')} --tag ${serverImage} ${root}`;
await $`docker build --tag stickybeak-check:machine ${join(root, 'images/machine')}`;
await runSmokeTest(serverImage);

process.exit(0);

// Starts the image with a read-only root and `/data` its one volume, and waits for its own health
// check to pass. The container shares the host's network, so it reaches the stub machine host.
async function runSmokeTest(image: string): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'stickybeak-smoke-'));

  const name = `stickybeak-smoke-${crypto.randomUUID()}`;

  const hosts = await startStubHosts({
    directory,
    seenAs: '/etc/stickybeak',
    listen: '127.0.0.1:8417',
    databasePath: '/data/stickybeak.db',
  });

  try {
    await $`docker run --detach --name ${name} --network host --read-only --volume ${name}:/data --volume ${directory}:/etc/stickybeak:ro ${image} --config ${hosts.configPath}`.quiet();

    await waitForHealth(name);

    process.stdout.write(`${image} is healthy\n`);
  } finally {
    await $`docker rm --force ${name}`.quiet().nothrow();
    await $`docker volume rm --force ${name}`.quiet().nothrow();
    await hosts.stop();

    await rm(directory, { recursive: true, force: true });
  }
}

async function waitForHealth(name: string): Promise<void> {
  const deadlineMs = Date.now() + healthLimitMs;

  while (Date.now() < deadlineMs) {
    const state =
      await $`docker inspect --format ${'{{.State.Status}} {{.State.Health.Status}}'} ${name}`.text();

    const [status, health] = state.trim().split(' ');

    if (health === 'healthy') {
      return;
    }

    if (status !== 'running') {
      break;
    }

    await Bun.sleep(500);
  }

  const logs = await $`docker logs ${name}`.quiet().nothrow();

  throw new Error(
    `the server image never turned healthy:\n${logs.stdout.toString()}${logs.stderr.toString()}`,
  );
}
