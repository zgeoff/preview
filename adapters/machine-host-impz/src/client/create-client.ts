import { createImpClient } from '@impz/client';
import type { ImpClient } from '@impz/client';
import type { Fetch, ImpzConnection, OpenSocket } from '../types.ts';

export function createClient(connection: ImpzConnection, openSocket?: OpenSocket): ImpClient {
  return createImpClient({
    url: connection.url,
    token: connection.token,
    fetch: (request) => sendRequest(connection.fetch, request),
    ...(openSocket !== undefined && { connect: openSocket }),
  });
}

// The service's fetch takes a URL and its options, and impz's client hands over a whole request.
async function sendRequest(fetch: Fetch, request: Request): Promise<Response> {
  const body = request.body === null ? null : await request.arrayBuffer();

  return fetch(request.url, {
    method: request.method,
    headers: request.headers,
    body,
    redirect: request.redirect,
    signal: request.signal,
  });
}
