import { expect, onTestFinished, test } from 'bun:test';
import { createTempDir } from '@zgeoff/testing/fs';
import { parseServerConfig } from '../config/parse-server-config.ts';
import { startStubHosts } from './start-stub-hosts.ts';

test('it writes a config that the server takes and that names files where the server sees them', async () => {
  const directory = createTempDir('stub-hosts').path;

  const hosts = await startStubHosts({
    directory,
    seenAs: '/etc/stickybeak',
    listen: '127.0.0.1:8417',
    databasePath: '/data/stickybeak.db',
  });

  onTestFinished(hosts.stop);

  const written = await Bun.file(`${directory}/config.yaml`).text();

  const parsed = parseServerConfig(written);

  expect(parsed).toMatchObject({
    kind: 'ok',
    config: {
      repos: [],
      github: { appKeyFile: '/etc/stickybeak/app-key.pem' },
      machines: { kind: 'impz', tokenFile: '/etc/stickybeak/impz-token' },
    },
  });
});
