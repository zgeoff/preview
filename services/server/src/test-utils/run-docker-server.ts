// The server as its own process, with real Docker machines and the real GitHub adapter, which talks
// to the fake GitHub at GITHUB_URL. It reads the config that CONFIG names, and listens on PORT. Each
// line `advance <ms>` on stdin moves the clock that the server reads, and its waits stay real.
import { readOptionalText, systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { parseServerConfig } from '../config/parse-server-config.ts';
import { startServer } from '../start-server.ts';
import { createGitHubFetch } from './create-github-fetch.ts';

const githubURL = process.env['GITHUB_URL'];
const configPath = process.env['CONFIG'];
const port = process.env['PORT'];

invariant(githubURL !== undefined && configPath !== undefined && port !== undefined);

const text = await readOptionalText(configPath);

const parsed = parseServerConfig(text ?? '');

invariant(parsed.kind === 'ok');

let offsetMs = 0;

const started = await startServer({
  config: {
    ...parsed.config,
    apiListen: `127.0.0.1:${port}`,
    publicURL: `http://127.0.0.1:${port}`,
  },
  fetch: createGitHubFetch(githubURL),
  openSocket: (url) => new WebSocket(url),
  clock: { ...systemClock, now: () => systemClock.now() + offsetMs },
  log: (message) => {
    process.stdout.write(`${message}\n`);
  },
});

invariant(started.kind === 'started', 'the server refused to start');

process.stdout.write(`listening on ${started.server.url}\n`);

for await (const line of console) {
  const delayMs = /^advance (?<delayMs>\d+)$/u.exec(line)?.groups?.['delayMs'];

  if (delayMs !== undefined) {
    offsetMs += Number(delayMs);

    process.stdout.write(`advanced ${delayMs}\n`);
  }
}
