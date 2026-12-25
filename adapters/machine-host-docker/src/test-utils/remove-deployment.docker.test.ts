import { expect, test } from 'bun:test';
import { createDeploymentName } from './create-deployment-name.ts';
import { readDocker } from './read-docker.ts';
import { removeDeployment } from './remove-deployment.ts';

test('it removes the volumes of its own deployment and leaves the others', async () => {
  const own = createDeploymentName();
  const other = createDeploymentName();

  await readDocker(['volume', 'create', '--label', `stickybeak.deployment=${own}`, `${own}.a`]);
  await readDocker(['volume', 'create', '--label', `stickybeak.deployment=${other}`, `${other}.a`]);
  await removeDeployment(own);

  const left = await readDocker([
    'volume',
    'ls',
    '--quiet',
    '--filter',
    'label=stickybeak.deployment',
  ]);

  expect({
    hasOwn: left.includes(`${own}.a`),
    hasOther: left.includes(`${other}.a`),
  }).toStrictEqual({ hasOwn: false, hasOther: true });
});
