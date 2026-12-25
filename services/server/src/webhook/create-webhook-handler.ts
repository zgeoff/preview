import { findRepoName } from '@stickybeak/previews';
import type { RepoConfig } from '@stickybeak/previews';
import type { Clock } from '@zgeoff/std';
import { match } from 'ts-pattern';
import * as z from 'zod';
import { hasValidSignature } from './has-valid-signature.ts';
import { readLimitedBody } from './read-limited-body.ts';

export interface WebhookDependencies {
  readonly secret: string;
  readonly repos: readonly RepoConfig[];
  readonly clock: Clock;
  readonly readRepo: (repo: string) => void;
}

const deliverySchema = z.object({
  repository: z.object({ full_name: z.string() }).optional(),
});

// Takes GitHub's deliveries. A delivery only names a repo to read again, so nothing else in it is
// trusted, and an old or repeated one does no harm.
export function createWebhookHandler(
  dependencies: WebhookDependencies,
): (request: Request) => Promise<Response> {
  const readDelivery = (request: Request, bytes: Uint8Array): Response => {
    const signature = request.headers.get('x-hub-signature-256');

    if (!hasValidSignature(dependencies.secret, bytes, signature)) {
      return new Response('The signature does not match.', { status: 401 });
    }

    const delivery = deliverySchema.safeParse(parseJSON(bytes));

    if (!delivery.success) {
      return new Response('The body is not a delivery.', { status: 400 });
    }

    const named = delivery.data.repository?.full_name;
    const repo = named === undefined ? null : findRepoName(dependencies.repos, named);

    if (repo !== null) {
      dependencies.readRepo(repo);
    }

    return new Response(null, { status: 202 });
  };

  return async (request) => {
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/webhook') {
      return new Response('Not found', { status: 404 });
    }

    const body = await readLimitedBody(request, dependencies.clock);

    return match(body)
      .with({ kind: 'read' }, (read) => readDelivery(request, read.bytes))
      .with({ kind: 'too-large' }, () => new Response('The body is too large.', { status: 413 }))
      .with({ kind: 'too-slow' }, () => new Response('The body took too long.', { status: 408 }))
      .with({ kind: 'broken' }, () => new Response('The body broke off.', { status: 400 }))
      .exhaustive();
  };
}

function parseJSON(bytes: Uint8Array): unknown {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));

    return value;
  } catch {
    return undefined;
  }
}
