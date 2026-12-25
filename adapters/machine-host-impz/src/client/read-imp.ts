import { ORPCError } from '@impz/client';
import type { Imp, ImpClient } from '@impz/client';

// The imp that a ref or an ID names, or null when there is none.
export async function readImp(
  client: ImpClient,
  ref: string,
  signal: AbortSignal,
): Promise<Imp | null> {
  try {
    return await client.imps.get({ name: ref }, { signal });
  } catch (error) {
    if (isNotFound(error)) {
      return null;
    }

    throw error;
  }
}

export function isNotFound(error: unknown): boolean {
  return error instanceof ORPCError && error.code === 'NOT_FOUND';
}
