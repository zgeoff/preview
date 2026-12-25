import { labels } from '../constants.ts';
import { readDocker } from './read-docker.ts';

// Removes every container and volume that carries the deployment's label, and nothing else.
export async function removeDeployment(deployment: string): Promise<void> {
  const filter = `label=${labels.deployment}=${deployment}`;

  const containers = await readIDs(['ps', '--all', '--quiet', '--filter', filter]);

  if (containers.length > 0) {
    await readDocker(['rm', '--force', '--volumes', ...containers]);
  }

  const volumes = await readIDs(['volume', 'ls', '--quiet', '--filter', filter]);

  if (volumes.length > 0) {
    await readDocker(['volume', 'rm', ...volumes]);
  }
}

async function readIDs(args: readonly string[]): Promise<string[]> {
  const output = await readDocker(args);

  return output.split('\n').filter((line) => line !== '');
}
