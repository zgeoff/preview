import { waitForOperation } from '@impz/client';
import type { MachineSpec } from '@stickybeak/previews';
import { pickFailure } from '../client/pick-failure.ts';
import type { ImpzHostContext } from '../types.ts';

// Makes the imp and waits for its boot.
export async function createImp(
  ctx: ImpzHostContext,
  spec: MachineSpec,
  signal: AbortSignal,
): Promise<void> {
  const options = ctx.options;

  // a create with other input under one key is a conflict, so the port is part of what it names
  const attempt = `${spec.name}:${spec.port}`;
  const retryKey = ctx.retryKeys.get(attempt) ?? crypto.randomUUID();

  ctx.retryKeys.set(attempt, retryKey);

  try {
    const operation = await ctx.client.imps.create(
      {
        name: spec.name,
        project: options.project,
        image: options.image,
        httpPort: spec.port,
        memoryMib: options.memoryMiB,
        maxMemoryMib: options.maxMemoryMiB,
        policy: { mode: 'public' },
        backup: false,
        retryKey,
      },
      { signal },
    );

    // impz answered, and a later create is a new one: it keeps a key for a day, so a kept one
    // would replay a refusal that room has since cured
    ctx.retryKeys.delete(attempt);

    await waitForOperation(ctx.client, operation.id, { signal });
  } catch (error) {
    if (pickFailure(error).kind !== 'no-answer') {
      ctx.retryKeys.delete(attempt);
    }

    throw error;
  }
}
