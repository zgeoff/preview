import { ORPCError, RPCSerializer } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { errorStatuses } from '@stickybeak/contract';
import type { Previews } from '@stickybeak/previews';
import type { TokenConfig } from '../types.ts';
import { createPreviewsRouter } from './create-previews-router.ts';
import { isAuthorized } from './is-authorized.ts';

const keepAliveMs = 5000;

// Serves the contract under /rpc to a caller with a token. A call without one learns nothing.
export function createAPIHandler(
  previews: Previews,
  tokens: readonly TokenConfig[],
): (request: Request) => Promise<Response> {
  const handler = new RPCHandler(createPreviewsRouter(previews), {
    errorStatuses,
    toFetchResponse: { eventStream: { keepAlive: { interval: keepAliveMs } } },
  });

  const serializer = new RPCSerializer();

  return async (request) => {
    if (!isAuthorized(request.headers.get('authorization'), tokens)) {
      const refusal = new ORPCError('UNAUTHORIZED', {
        message: 'The call needs a bearer token that the server knows.',
      });

      const body = serializer.serialize(refusal.toJSON());

      return Response.json(body, { status: 401 });
    }

    const result = await handler.handle(request, { prefix: '/rpc' });

    return result.matched ? result.response : new Response('Not found', { status: 404 });
  };
}
