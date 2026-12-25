import { onTestFinished } from 'bun:test';
import { join } from 'node:path';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import type { contract } from '@stickybeak/contract';
import { createFakeCodeHost, createFakeMachineHost } from '@stickybeak/previews/test-utils';
import type { FakeCodeHost, FakeMachineHost } from '@stickybeak/previews/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import type { FakeClock } from '@zgeoff/testing/clock';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { parseServerConfig } from '../config/parse-server-config.ts';
import { startServer } from '../start-server.ts';
import type { Server } from '../start-server.ts';
import { buildConfigText } from './build-config-text.ts';

export interface TestServer extends Server {
  readonly client: ContractRouterClient<typeof contract>;
  readonly machines: FakeMachineHost;
  readonly codeHost: FakeCodeHost;
  readonly clock: FakeClock;
  readonly log: string[];

  // Where every preview's app answers, with 200.
  readonly appURL: string;
}

export const testComposeText = `x-preview:
  port: 8080
  health: /health
services:
  web: {}
  db: {}
`;

// The real server on a free port and a database of its own, with fake hosts, a fake clock and one
// repo, `acme/greenhouse`, that has a `main` branch.
export async function startTestServer(): Promise<TestServer> {
  const directory = createTempDir('stickybeak');
  const app = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('the app') });

  onTestFinished(() => app.stop(true));

  const parsed = parseServerConfig(buildConfigText(join(directory.path, 'stickybeak.db')));

  invariant(parsed.kind === 'ok');

  const machines = createFakeMachineHost({ buildURL: () => app.url.origin });
  const codeHost = createFakeCodeHost();
  const clock = createFakeClock({ startMs: Date.parse('2026-01-05T09:00:00.000Z') });
  const log: string[] = [];

  codeHost.addCommit({
    repo: 'acme/greenhouse',
    ref: 'main',
    files: { 'preview/compose.yaml': testComposeText },
  });

  const started = await startServer({
    config: parsed.config,
    machines,
    codeHost,
    fetch,
    openSocket: (url) => new WebSocket(url),
    clock,
    log: (message) => {
      log.push(message);
    },
  });

  invariant(started.kind === 'started');
  onTestFinished(() => started.server.stop());

  const link = new RPCLink({
    origin: started.server.url,
    url: '/rpc',
    headers: { authorization: 'Bearer test-token' },
  });

  const client: ContractRouterClient<typeof contract> = createORPCClient(link);

  return { ...started.server, client, machines, codeHost, clock, log, appURL: app.url.origin };
}
