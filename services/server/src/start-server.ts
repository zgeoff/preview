import type { Fetch } from '@stickybeak/code-host-github';
import type { OpenSocket } from '@stickybeak/machine-host-impz';
import { openPreviewStore } from '@stickybeak/preview-store-sqlite';
import { createPreviews, parseDuration } from '@stickybeak/previews';
import type { CodeHost, MachineHost, Previews } from '@stickybeak/previews';
import { readOptionalText, toSettledResult } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { createLoops } from './create-loops.ts';
import { createPollLoop } from './create-poll-loop.ts';
import { createRequestHandler } from './create-request-handler.ts';
import { createCodeHost } from './hosts/create-code-host.ts';
import { createMachineHost } from './hosts/create-machine-host.ts';
import { startListener } from './start-listener.ts';
import type { ServerConfig } from './types.ts';
import { createWebhookHandler } from './webhook/create-webhook-handler.ts';

export interface ServerDependencies {
  readonly config: ServerConfig;

  // In place of the machine host that the config asks for.
  readonly machines?: MachineHost;

  // In place of the GitHub adapter that the config asks for.
  readonly codeHost?: CodeHost;

  // The GitHub and impz adapters' way out.
  readonly fetch: Fetch;

  // Opens the WebSocket that the impz adapter runs a command over.
  readonly openSocket: OpenSocket;
  readonly clock: Clock;
  readonly log: (message: string) => void;
}

export interface Server {
  readonly url: string;

  // Null when the config has no webhook.
  readonly webhookURL: string | null;
  readonly previews: Previews;
  readonly stop: () => Promise<void>;
}

export type StartedServer =
  | { kind: 'started'; server: Server }
  | { kind: 'refused'; message: string };

// The composition root: builds the adapters, opens the store, recovers what a stop cut off, starts
// the loops and serves.
export async function startServer(dependencies: ServerDependencies): Promise<StartedServer> {
  const config = dependencies.config;
  const clock = dependencies.clock;
  const log = dependencies.log;

  const hosted =
    dependencies.machines === undefined
      ? await createMachineHost(config, {
          clock,
          fetch: dependencies.fetch,
          openSocket: dependencies.openSocket,
          createID: () => crypto.randomUUID(),
        })
      : { kind: 'ok' as const, machines: dependencies.machines };

  if (hosted.kind === 'refused') {
    return hosted;
  }

  const machines = hosted.machines;

  const created =
    dependencies.codeHost === undefined
      ? await createCodeHost(config, dependencies.fetch, clock)
      : { kind: 'ok' as const, codeHost: dependencies.codeHost };

  if (created.kind === 'refused') {
    return created;
  }

  const codeHost = created.codeHost;

  const webhook = await readWebhook(config);

  if (webhook.kind === 'refused') {
    return webhook;
  }

  const opened = await openPreviewStore(config.databasePath);

  if (opened.kind === 'locked') {
    return {
      kind: 'refused',
      message: `databasePath: another server holds ${config.databasePath}. Run one copy of it.`,
    };
  }

  const previews = createPreviews({
    machines,
    codeHost,
    store: opened.store,
    clock,
    createID: createPreviewSuffix,
    probeApp: async (url, signal) => {
      const answer = await fetch(url, { redirect: 'manual', signal });

      await answer.body?.cancel();

      return { status: answer.status };
    },
    log,
    config: buildPreviewsConfig(config),
  });

  await previews.recover();

  const loops = createLoops({ previews, clock, log });

  const poll = createPollLoop({
    previews,
    codeHost,
    clock,
    log,
    everyMs: parsePollInterval(config),
  });

  const listeners: Bun.Server<unknown>[] = [];

  const stop = async () => {
    // the listeners first, so no request starts work that is stopping
    for (const listener of listeners) {
      await listener.stop(true);
    }

    await poll.stop();
    await loops.stop();
    await previews.stop();
    await opened.close();
  };

  let field = 'apiListen';

  try {
    const api = startListener({
      listen: config.apiListen,
      handle: createRequestHandler({ previews, machines, tokens: config.tokens }),
      log,
    });

    listeners.push(api);

    let webhookURL: string | null = null;

    if (webhook.listen !== null) {
      field = 'github.webhook.listen';

      const listener = startListener({
        listen: webhook.listen,
        handle: createWebhookHandler({
          secret: webhook.secret,
          repos: config.repos,
          clock,
          readRepo: poll.readRepo,
        }),
        log,
      });

      listeners.push(listener);

      webhookURL = listener.url.origin;
    }

    return {
      kind: 'started',
      server: { url: api.url.origin, webhookURL, previews, stop },
    };
  } catch (error) {
    await stop();

    return { kind: 'refused', message: `${field}: could not listen. ${String(error)}` };
  }
}

type Webhook =
  | { kind: 'ok'; listen: string | null; secret: string }
  | { kind: 'refused'; message: string };

async function readWebhook(config: ServerConfig): Promise<Webhook> {
  const webhook = config.github.webhook;

  if (webhook === undefined) {
    return { kind: 'ok', listen: null, secret: '' };
  }

  const file = await toSettledResult(readOptionalText(webhook.secretFile));

  if (file.status === 'rejected') {
    return {
      kind: 'refused',
      message: `github.webhook.secretFile: the server can't read ${webhook.secretFile}. Name a file that it can read.`,
    };
  }

  const secret = file.value?.trim() ?? '';

  if (secret === '') {
    return {
      kind: 'refused',
      message: `github.webhook.secretFile: there is no secret at ${webhook.secretFile}.`,
    };
  }

  return { kind: 'ok', listen: webhook.listen, secret };
}

const idAlphabet = '0123456789abcdefghijklmnopqrstuvwxyz';

// Six lower-case letters and digits.
function createPreviewSuffix(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));

  return Array.from(bytes, (byte) => idAlphabet[byte % idAlphabet.length]).join('');
}

function buildPreviewsConfig(config: ServerConfig) {
  const defaultMs = parseDuration(config.expiry.default);
  const idleAfterMs = parseDuration(config.idleAfter);

  invariant(defaultMs !== null && idleAfterMs !== null);

  return {
    publicURL: config.publicURL,
    repos: config.repos,
    expiry: { defaultMs, cap: config.expiry.cap },
    idleAfterMs,
  };
}

// A webhook tells of a change at once, so the poll behind it can be slower.
function parsePollInterval(config: ServerConfig): number {
  const fallback = config.github.webhook === undefined ? '1m' : '5m';
  const everyMs = parseDuration(config.github.pollEvery ?? fallback);

  invariant(everyMs !== null);

  return everyMs;
}
