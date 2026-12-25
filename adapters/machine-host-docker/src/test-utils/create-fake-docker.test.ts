import { expect, test } from 'bun:test';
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
