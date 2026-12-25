import { openPreviewStore } from '@stickybeak/preview-store-sqlite';
import { createPreviews, parseDuration, formatErrorName } from '@stickybeak/previews';
import type { CodeHost, MachineHost, Previews } from '@stickybeak/previews';
import type { Clock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { createLoops } from './create-loops.ts';
import { createRequestHandler } from './create-request-handler.ts';
import type { ServerConfig } from './types.ts';

export interface ServerDependencies {
  readonly config: ServerConfig;

  // Null when this version includes no adapter for what the config asks for.
  readonly machines: MachineHost | null;
  readonly codeHost: CodeHost | null;
  readonly clock: Clock;
  readonly log: (message: string) => void;
}

export interface Server {
  readonly url: string;
  readonly previews: Previews;
  readonly stop: () => Promise<void>;
}

export type StartedServer =
  | { kind: 'started'; server: Server }
  | { kind: 'refused'; message: string };

// The composition root: opens the store, recovers what a stop cut off, starts the loops and serves.
export async function startServer(dependencies: ServerDependencies): Promise<StartedServer> {
  const config = dependencies.config;
  const machines = dependencies.machines;
  const codeHost = dependencies.codeHost;
  const clock = dependencies.clock;
  const log = dependencies.log;

  if (machines === null || codeHost === null) {
    return { kind: 'refused', message: formatMissingAdapters(dependencies) };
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
  const handleRequest = createRequestHandler({ previews, machines, tokens: config.tokens });
  const separator = config.apiListen.lastIndexOf(':');

  const stopParts = async () => {
    await loops.stop();
    await previews.stop();
    await opened.close();
  };

  try {
    const listener = Bun.serve({
      hostname: config.apiListen.slice(0, separator).replaceAll(/[[\]]/gu, ''),
      port: Number(config.apiListen.slice(separator + 1)),
      fetch: (request, server) => {
        // a wait, a command and a followed log each stay quiet longer than Bun's idle timeout
        server.timeout(request, 0);

        return handleRequest(request);
      },

      // Bun's own handler prints the whole error, which can carry a command's output
      error: (error) => {
        log(`a request failed: ${formatErrorName(error)}`);

        return new Response('Internal error', { status: 500 });
      },
    });

    return {
      kind: 'started',
      server: {
        url: listener.url.origin,
        previews,
        stop: async () => {
          await listener.stop(true);

          await stopParts();
        },
      },
    };
  } catch (error) {
    await stopParts();

    return { kind: 'refused', message: `apiListen: could not listen. ${String(error)}` };
  }
}

function formatMissingAdapters(dependencies: ServerDependencies): string {
  const problems = [
    dependencies.machines === null
      ? `machines.kind: this version doesn't include the ${dependencies.config.machines.kind} machine host.`
      : null,
    dependencies.codeHost === null
      ? "github: this version doesn't include the GitHub adapter."
      : null,
  ];

  return [
    ...problems.filter((problem) => problem !== null),
    'This version of stickybeak cannot deploy a real preview yet.',
  ].join('\n');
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
