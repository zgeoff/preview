import { waitForOperation } from '@impz/client';
import type { Imp } from '@impz/client';
import { readImp } from '../client/read-imp.ts';
import { creatingRetryMs } from '../constants.ts';
import type { ImpzHostContext } from '../types.ts';
import { buildRef } from './build-ref.ts';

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

    return;
  }

  // newer operations pushed the create out of the list, so the imp itself says when it ends
  const ref = buildRef(ctx.options.project, imp.name);
  let current: Imp | null = imp;

  while (current?.state === 'creating') {
    await ctx.options.clock.sleep(creatingRetryMs, signal);

    signal.throwIfAborted();

    current = await readImp(ctx.client, ref, signal);
  }
}
