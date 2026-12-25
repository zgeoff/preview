import { ignoreRejection } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type * as z from 'zod';
import type { Fetch } from '../types.ts';
import { collectRateLimitWait } from './collect-rate-limit-wait.ts';
import type { RefusedAnswer } from './collect-rate-limit-wait.ts';
import { GitHubError } from './github-error.ts';

const pageSize = 100;

export interface GitHubRequest {
  readonly method: 'GET' | 'PATCH' | 'POST';

  // Below the API's address, with its query.
  readonly path: string;

  // An installation token, or the App's JWT.
  readonly token: string;
  readonly body?: unknown;
  readonly accept?: string;

  // The statuses of a refusal that the caller reads as an answer.
  readonly allow?: readonly number[];
}

export interface GitHubAnswer {
  readonly status: number;
  readonly headers: Headers;
  readonly text: string;
}

export interface GitHubClient {
  // Throws a GitHubError on a refusal that the request doesn't allow.
  readonly send: (request: GitHubRequest) => Promise<GitHubAnswer>;
  readonly read: <T>(request: GitHubRequest, schema: z.ZodType<T>) => Promise<T>;

  // Null for a status that the request allows, such as a 404.
  readonly readOptional: <T>(request: GitHubRequest, schema: z.ZodType<T>) => Promise<T | null>;

  // Every page of a list.
  readonly readPages: <T>(request: GitHubRequest, schema: z.ZodType<T>) => Promise<T[]>;

  // The stream of an archive. The limit covers each request up to its headers, and never the body.
  readonly readArchive: (path: string, token: string) => Promise<ReadableStream<Uint8Array>>;
}

export interface GitHubClientDependencies {
  readonly fetch: Fetch;
  readonly clock: Clock;
}

export function createGitHubClient(dependencies: GitHubClientDependencies): GitHubClient {
  const send = async (request: GitHubRequest): Promise<GitHubAnswer> => {
    const answer = await runWithRateLimit(dependencies, formatRoute(request), () =>
      runRequest(dependencies, request),
    );

    if (answer.status < 300 || request.allow?.includes(answer.status) === true) {
      return answer;
    }

    throw new GitHubError(
      `GitHub answered ${answer.status} to ${formatRoute(request)}`,
      answer.status,
    );
  };

  const read = async <T>(request: GitHubRequest, schema: z.ZodType<T>): Promise<T> => {
    const answer = await send(request);

    return parseAnswer(answer, schema, request);
  };

  const readOptional = async <T>(request: GitHubRequest, schema: z.ZodType<T>) => {
    const answer = await send(request);

    return answer.status < 300 ? parseAnswer(answer, schema, request) : null;
  };

  return {
    send,
    read,
    readOptional,
    readPages: async <T>(request: GitHubRequest, schema: z.ZodType<T>) => {
      const separator = request.path.includes('?') ? '&' : '?';
      const pages: T[] = [];
      let path: string | null = `${request.path}${separator}per_page=${pageSize}`;

      while (path !== null) {
        const page = { ...request, path };

        const answer = await send(page);

        pages.push(parseAnswer(answer, schema, page));

        path = parseNextPath(answer.headers, page);
      }

      return pages;
    },
    readArchive: (path, token) => readArchive(dependencies, path, token),
  };
}

const longestWaitMs = 60_000;

// Runs the request, and once more when a rate limit refuses it and names a wait that is short
// enough.
async function runWithRateLimit<T extends RefusedAnswer>(
  dependencies: GitHubClientDependencies,
  route: string,
  run: () => Promise<T>,
): Promise<T> {
  const first = await run();

  const limit = collectRateLimitWait(first, dependencies.clock.now());

  if (limit.kind === 'none') {
    return first;
  }

  if (limit.waitMs !== null && limit.waitMs <= longestWaitMs) {
    await dependencies.clock.sleep(limit.waitMs);

    const second = await run();

    if (collectRateLimitWait(second, dependencies.clock.now()).kind === 'none') {
      return second;
    }
  }

  // with no status, so no caller reads a rate limit as a refusal of access
  throw new GitHubError(`GitHub's rate limit refused ${route}`, null);
}

// The request without its query, which can hold a token.
function formatRoute(request: Pick<GitHubRequest, 'method' | 'path'>): string {
  return `${request.method} ${request.path.split('?')[0]}`;
}

const apiURL = 'https://api.github.com';

function runRequest(
  dependencies: GitHubClientDependencies,
  request: GitHubRequest,
): Promise<GitHubAnswer> {
  return runLimited(dependencies.clock, formatRoute(request), async (signal) => {
    const response = await dependencies.fetch(`${apiURL}${request.path}`, {
      method: request.method,
      headers: {
        accept: request.accept ?? 'application/vnd.github+json',
        authorization: `Bearer ${request.token}`,
        'user-agent': 'stickybeak',
        'x-github-api-version': '2022-11-28',
      },
      ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
      signal,
    });

    const text = await response.text();

    return { status: response.status, headers: response.headers, text };
  });
}

const requestLimitMs = 30_000;

// Gives the work 30 seconds, and turns every failure into an error that holds nothing of the
// request but its route.
async function runLimited<T>(
  clock: Clock,
  route: string,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();

  const late = Promise.withResolvers<never>();

  const cancel = clock.schedule(() => {
    controller.abort();

    // the limit holds even for a `fetch` that is slow to act on its signal
    late.reject(controller.signal.reason);
  }, requestLimitMs);

  try {
    return await Promise.race([work(controller.signal), late.promise]);
  } catch (error) {
    if (error instanceof GitHubError) {
      throw error;
    }

    const problem = controller.signal.aborted
      ? 'GitHub did not answer within 30 seconds'
      : 'GitHub could not be reached';

    throw new GitHubError(`${problem}: ${route}`, null);
  } finally {
    cancel();
  }
}

function parseAnswer<T>(answer: GitHubAnswer, schema: z.ZodType<T>, request: GitHubRequest): T {
  const parsed = schema.safeParse(parseJSON(answer.text));

  if (!parsed.success) {
    throw new GitHubError(
      `GitHub answered ${formatRoute(request)} with a body of another shape`,
      answer.status,
    );
  }

  return parsed.data;
}

function parseJSON(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text);

    return value;
  } catch {
    return undefined;
  }
}

// The path of the next page, from the Link header.
function parseNextPath(headers: Headers, request: GitHubRequest): string | null {
  const next = /<(?<url>[^>]+)>;\s*rel="next"/u.exec(headers.get('link') ?? '')?.groups?.['url'];

  if (next === undefined) {
    return null;
  }

  const url = new URL(next);

  // the token goes to the API alone
  if (url.origin !== apiURL) {
    throw new GitHubError(`GitHub named a next page elsewhere: ${formatRoute(request)}`, null);
  }

  return `${url.pathname}${url.search}`;
}

async function readArchive(
  dependencies: GitHubClientDependencies,
  path: string,
  token: string,
): Promise<ReadableStream<Uint8Array>> {
  const route = formatRoute({ method: 'GET', path });

  const redirect = await runWithRateLimit(dependencies, route, () =>
    runLimited(dependencies.clock, route, async (signal) => {
      const response = await dependencies.fetch(`${apiURL}${path}`, {
        headers: { authorization: `Bearer ${token}`, 'user-agent': 'stickybeak' },
        redirect: 'manual',
        signal,
      });

      const text = await readRefusalText(response, dependencies.clock.now());

      return { status: response.status, headers: response.headers, text };
    }),
  );

  const location = redirect.headers.get('location');

  if (redirect.status !== 302 || location === null) {
    throw new GitHubError(`GitHub answered ${redirect.status} to ${route}`, redirect.status);
  }

  invariant(location.startsWith('https://'), 'GitHub names an https address for an archive');

  const archiveRoute = `the archive of ${route}`;

  const download = await runWithRateLimit(dependencies, archiveRoute, () =>
    runLimited(dependencies.clock, archiveRoute, async (signal) => {
      // the address carries its own token, so the installation token stays with the API
      const response = await dependencies.fetch(location, {
        headers: { 'user-agent': 'stickybeak' },
        signal,
      });

      const body = response.status === 200 ? response.body : null;
      const text = body === null ? await readRefusalText(response, dependencies.clock.now()) : '';

      return { status: response.status, headers: response.headers, text, body };
    }),
  );

  if (download.body === null) {
    throw new GitHubError(`GitHub answered ${download.status} to ${archiveRoute}`, download.status);
  }

  return download.body;
}

// The body of a 403 whose headers name no rate limit, because its text alone can say it is one. Any
// other body may never end, so it is cancelled unread.
async function readRefusalText(response: Response, nowMs: number): Promise<string> {
  const refusal = { status: response.status, headers: response.headers, text: '' };
  const needsText = response.status === 403 && collectRateLimitWait(refusal, nowMs).kind === 'none';

  if (!needsText) {
    ignoreRejection(response.body?.cancel(), 'nothing reads the body');

    return '';
  }

  const text = await response.text();

  return text;
}
