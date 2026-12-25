import { expect, test } from 'bun:test';
import { buildExecArgs, buildRecordArgs } from '../run/build-exec-args.ts';
import { createFakeDocker } from './create-fake-docker.ts';

test('it lists only the volumes that pass each label filter', async () => {
  const docker = createFakeDocker();

  docker.spawn({ argv: ['docker', 'volume', 'create', '--label', 'owner=ines', 'seeds'] });
  docker.spawn({ argv: ['docker', 'volume', 'create', '--label', 'owner=omar', 'soil'] });

  const listed = docker.spawn({
    argv: ['docker', 'volume', 'ls', '--filter', 'label=owner=ines'],
  });

  const output = await new Response(listed.stdout).text();

  expect(output).toBe('seeds');
});

test('it fails only the next command that starts with the words', async () => {
  const docker = createFakeDocker();

  docker.failOnce('volume ls', 'the daemon is busy');

  const first = docker.spawn({ argv: ['docker', 'volume', 'ls'] });
  const second = docker.spawn({ argv: ['docker', 'volume', 'ls'] });

  const exits = await Promise.all([first.exited, second.exited]);

  expect(exits).toStrictEqual([1, 0]);
});

test('it ends a hung command only when it is killed', async () => {
  const docker = createFakeDocker();

  docker.hang('stop');

  const child = docker.spawn({ argv: ['docker', 'stop', 'container-1'] });

  child.kill();

  expect({ exit: await child.exited, kills: docker.countKills() }).toStrictEqual({
    exit: null,
    kills: 1,
  });
});

test('it keeps the labels of a volume that is created again', () => {
  const docker = createFakeDocker();

  docker.spawn({ argv: ['docker', 'volume', 'create', '--label', 'owner=ines', 'seeds'] });
  docker.spawn({ argv: ['docker', 'volume', 'create', '--label', 'owner=omar', 'seeds'] });

  expect([...docker.volumes.values()]).toStrictEqual([
    { Name: 'seeds', Labels: { owner: 'ines' } },
  ]);
});

test('it ends only the next command that starts with the words with no exit code', async () => {
  const docker = createFakeDocker();

  docker.dropOnce('volume ls');

  const first = docker.spawn({ argv: ['docker', 'volume', 'ls'] });
  const second = docker.spawn({ argv: ['docker', 'volume', 'ls'] });

  const exits = await Promise.all([first.exited, second.exited]);

  expect(exits).toStrictEqual([null, 0]);
});

test('it applies a held command only when it lands', () => {
  const docker = createFakeDocker();

  docker.spawn({ argv: ['docker', 'volume', 'create', 'seeds'] });

  const land = docker.holdOnce('volume rm');

  docker.spawn({ argv: ['docker', 'volume', 'rm', 'seeds'] });

  const before = [...docker.volumes.keys()];

  land();

  expect({ before, after: [...docker.volumes.keys()] }).toStrictEqual({
    before: ['seeds'],
    after: [],
  });
});

test('it hands out the exit code of a command run in a machine once', async () => {
  const docker = createFakeDocker();

  docker.endOnce(3);

  const child = docker.spawn({
    argv: [
      'docker',
      ...buildExecArgs({
        containerID: 'container-1',
        runID: 'run-1',
        argv: ['true'],
        variables: [],
        hasStdin: false,
      }),
    ],
  });

  const argv = ['docker', ...buildRecordArgs('container-1', 'run-1')];

  const first = await new Response(docker.spawn({ argv }).stdout).text();
  const second = await new Response(docker.spawn({ argv }).stdout).text();

  expect({ exitCode: await child.exited, first, second }).toStrictEqual({
    exitCode: 3,
    first: '3\n',
    second: '',
  });
});
