// The server as its own process, with fake hosts and a fake clock, for a test that drives it from
// outside. It takes a port from PORT and a folder from STICKYBEAK_DIR. Each line `advance <ms>`
// on stdin moves the clock.
import { join } from 'node:path';
import { createFakeCodeHost, createFakeMachineHost } from '@stickybeak/previews/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { parseServerConfig } from '../config/parse-server-config.ts';
import { startServer } from '../start-server.ts';
import { buildConfigText } from './build-config-text.ts';

const port = process.env['PORT'];
const directory = process.env['STICKYBEAK_DIR'];

invariant(port !== undefined && directory !== undefined);

const app = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('the app') });

const config = buildConfigText(join(directory, 'stickybeak.db')).replaceAll(
  /127\.0\.0\.1:(?:0|8417)/gu,
  `127.0.0.1:${port}`,
);

const parsed = parseServerConfig(config);

invariant(parsed.kind === 'ok');

const codeHost = createFakeCodeHost();
const clock = createFakeClock({ startMs: Date.parse('2026-01-05T09:00:00.000Z') });

codeHost.addCommit({
  repo: 'acme/greenhouse',
  ref: 'main',
  files: {
    'preview/compose.yaml':
      'x-preview: { port: 8080, health: /health }\nservices: { web: {}, db: {} }\n',
  },
});

const started = await startServer({
  config: parsed.config,
  machines: createFakeMachineHost({ buildURL: () => app.url.origin }),
  codeHost,
  fetch,
  openSocket: (url) => new WebSocket(url),
  clock,
  log: (message) => {
    process.stdout.write(`${message}\n`);
  },
});

invariant(started.kind === 'started');

for await (const line of console) {
  const delayMs = /^advance (?<delayMs>\d+)$/u.exec(line)?.groups?.['delayMs'];

  if (delayMs !== undefined) {
    clock.advance(Number(delayMs));
    process.stdout.write(`advanced ${delayMs}\n`);
  }
}
