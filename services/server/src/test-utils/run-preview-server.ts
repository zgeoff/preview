// The server as this repo's own preview runs it: fake hosts, a real clock, one sample preview in each
// lasting status, and an index page that links to them. It takes PREVIEW_URL, the origin a browser
// opens, and STICKYBEAK_DIR, the folder for its database. The API's token is `test-token`.
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import type { contract } from '@stickybeak/contract';
import { createFakeCodeHost, createFakeMachineHost } from '@stickybeak/previews/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { parseServerConfig } from '../config/parse-server-config.ts';
import { startServer } from '../start-server.ts';
import { buildConfigText } from './build-config-text.ts';

const publicURL = process.env['PREVIEW_URL'];
const directory = process.env['STICKYBEAK_DIR'];

invariant(publicURL !== undefined && directory !== undefined);

const repo = 'acme/greenhouse';
const composeText = 'x-preview: { port: 8080, health: / }\nservices: { web: {}, db: {} }\n';
const databasePath = join(directory, 'stickybeak.db');

// the fake hosts forget everything at a restart, so the previews that a database kept would be gone
await Promise.all(
  ['', '-shm', '-wal'].map((suffix) => rm(`${databasePath}${suffix}`, { force: true })),
);

// every sample preview opens this one app, which only this container reaches
const app = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: () => new Response('the app of a sample preview\n'),
});

const configText = buildConfigText(databasePath).replace(
  'publicURL: http://127.0.0.1:8417',
  () => `publicURL: ${publicURL}`,
);

// each sample keeps its status for as long as a preview can last
const parsed = parseServerConfig(`${configText}idleAfter: 7d\nexpiry: { default: 7d, cap: 7d }\n`);

invariant(parsed.kind === 'ok');

const codeHost = createFakeCodeHost();
const machines = createFakeMachineHost({ buildURL: () => app.url.origin });

const headCommit = codeHost.addCommit({
  repo,
  ref: 'main',
  files: { 'preview/compose.yaml': composeText },
});

codeHost.openPullRequest(repo, { number: 12, headCommit });

const started = await startServer({
  config: parsed.config,
  machines,
  codeHost,
  fetch,
  openSocket: (url) => new WebSocket(url),
  clock: systemClock,
  log: (message) => {
    process.stdout.write(`${message}\n`);
  },
});

invariant(started.kind === 'started');

const apiURL = started.server.url;

const link = new RPCLink({
  origin: apiURL,
  url: '/rpc',
  headers: { authorization: 'Bearer test-token' },
});

const client: ContractRouterClient<typeof contract> = createORPCClient(link);

await createSamples();

Bun.serve({
  port: 8080,
  hostname: '0.0.0.0',
  idleTimeout: 0,
  fetch: (request) => answer(request),
});

process.stdout.write('listening on port 8080\n');

// One preview that failed to build, one asleep and one ready. The pull request's preview waits.
async function createSamples(): Promise<void> {
  machines.setBehaviourOnce('--build', { stderr: 'web: the build failed\n', exitCode: 1 });

  await createSettled();

  const asleep = await createSettled();

  for (const machine of await machines.list()) {
    if (machine.name.includes(asleep.replace('pv_', ''))) {
      await machines.sleep(machine.name);
    }
  }

  await createSettled();
}

async function createSettled(): Promise<string> {
  const created = await client.previews.create({ repo, ref: 'main' });

  await client.previews.wait({ previewID: created.previewID });

  return created.previewID;
}

async function answer(request: Request): Promise<Response> {
  const url = new URL(request.url);

  if (url.pathname === '/') {
    const index = await readIndex();

    return new Response(index, { headers: { 'content-type': 'text/html' } });
  }

  if (url.pathname === '/app') {
    return fetch(app.url);
  }

  const target = new URL(apiURL);

  // set apart from the origin, because a path such as `//example.com` would replace the host
  target.pathname = url.pathname;
  target.search = url.search;

  const answered = await fetch(target, {
    method: request.method,
    headers: request.headers,
    body: request.body,
    redirect: 'manual',
  });

  // a ready preview's link leads to its app, which the browser reaches at /app
  const isAppLink = answered.headers.get('location')?.startsWith(app.url.origin) === true;

  return isAppLink ? Response.redirect(`${publicURL}/app`) : answered;
}

async function readIndex(): Promise<string> {
  const previews = await client.previews.list({ includeEnded: true });

  const items = previews.map(
    (preview) =>
      `<li><a href="/open/${preview.previewID}">${preview.previewID}</a> ${preview.status}</li>`,
  );

  return `<!doctype html><title>stickybeak</title><h1>Sample previews</h1><ul>${items.join('')}</ul>`;
}
