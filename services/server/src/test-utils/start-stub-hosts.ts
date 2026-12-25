import { generateKeyPairSync } from 'node:crypto';
import { chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { startTestImpz } from '@stickybeak/machine-host-impz/test-utils';

export interface StubHostsOptions {
  // An existing folder that takes the config file and the files it names.
  readonly directory: string;

  // Where the server sees that folder, such as the mount point of a container.
  readonly seenAs: string;
  readonly listen: string;
  readonly databasePath: string;
}

export interface StubHosts {
  // The config file's path, as the server sees it.
  readonly configPath: string;
  readonly stop: () => Promise<void>;
}

// Writes a config that the real server starts on: an impd on stand-ins for the machine host, and a
// throwaway GitHub App key. The config allows no repo, so the server never calls GitHub.
export async function startStubHosts(options: StubHostsOptions): Promise<StubHosts> {
  const impz = await startTestImpz();

  const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
    type: 'pkcs1',
    format: 'pem',
  });

  const config = `
apiListen: ${options.listen}
publicURL: http://127.0.0.1:8417
databasePath: ${options.databasePath}
tokens: []
repos: []
github:
  appClientID: Iv23example
  appKeyFile: ${join(options.seenAs, 'app-key.pem')}
machines:
  kind: impz
  url: ${impz.impd.url}
  tokenFile: ${join(options.seenAs, 'impz-token')}
  project: previews
  image: machine
`;

  const files = { 'app-key.pem': key, 'impz-token': `${impz.token}\n`, 'config.yaml': config };

  // a container's user is not the one who wrote them
  await chmod(options.directory, 0o755);

  for (const [name, text] of Object.entries(files)) {
    await Bun.write(join(options.directory, name), text);

    await chmod(join(options.directory, name), 0o644);
  }

  return { configPath: join(options.seenAs, 'config.yaml'), stop: impz.impd.stop };
}
