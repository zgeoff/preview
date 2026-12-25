import type { MachineHost, Previews } from '@stickybeak/previews';
import { createAPIHandler } from './api/create-api-handler.ts';
import { handleLinkRequest } from './links/handle-link-request.ts';
import type { TokenConfig } from './types.ts';

export interface RequestHandlerDependencies {
  readonly previews: Previews;
  readonly machines: MachineHost;
  readonly tokens: readonly TokenConfig[];
}

// Routes the API, the links and the health check, which share one listener.
export function createRequestHandler(
  dependencies: RequestHandlerDependencies,
): (request: Request) => Promise<Response> {
  const handleAPIRequest = createAPIHandler(dependencies.previews, dependencies.tokens);

  return async (request) => {
    const path = new URL(request.url).pathname;

    if (path.startsWith('/rpc/')) {
      const response = await handleAPIRequest(request);

      return response;
    }

    const id = /^\/open\/(?<id>[\w-]+)$/u.exec(path)?.groups?.['id'];

    if (id !== undefined) {
      const response = await handleLinkRequest(dependencies.previews, request, id);

      return response;
    }

    if (path === '/health' && request.method === 'GET') {
      const response = await readHealth(dependencies.machines);

      return response;
    }

    return new Response('Not found', { status: 404 });
  };
}

async function readHealth(machines: MachineHost): Promise<Response> {
  try {
    await machines.list();

    return new Response('ok');
  } catch {
    return new Response('The machine host does not answer.', { status: 503 });
  }
}
