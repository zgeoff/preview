import { waitForOperation } from '@impz/client';
import type { Imp } from '@impz/client';
import type { ImpzHostContext } from '../types.ts';

// The newest operations to look through for the create of an imp that is still being made.
const operationsRead = 1000;

// Waits for the create that another call started. An imp whose create has ended is left as it is.
export async function waitForCreate(
  ctx: ImpzHostContext,
  imp: Imp,
  signal: AbortSignal,
): Promise<void> {
  const operations = await ctx.client.operations.list({ limit: operationsRead }, { signal });

  const create = operations.find(
    (operation) => operation.kind === 'imp.create' && operation.impId === imp.id,
  );

  if (create !== undefined) {
    await waitForOperation(ctx.client, create.id, { signal });
  }
}
