import { expect, test } from 'bun:test';
import { parseServerConfig } from '../config/parse-server-config.ts';
import { buildConfigText } from './build-config-text.ts';

test('it builds a config that the server takes', () => {
  const parsed = parseServerConfig(buildConfigText('/var/lib/stickybeak.db'));

  expect(parsed).toMatchObject({ kind: 'ok' });
});
