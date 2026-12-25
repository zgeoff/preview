import type { Imp } from '@impz/client';
import type { Machine } from '@stickybeak/previews';
import { isNotFound } from '../client/read-imp.ts';
import { toImpzError } from '../client/to-impz-error.ts';
import { withTimeLimit } from '../client/with-time-limit.ts';
import { answerLimitMs } from '../constants.ts';
import type { ImpzHostContext } from '../types.ts';
import { readMachine } from './read-machine.ts';

// The imps of the configured project, whatever else the token can see.
export async function listMachines(ctx: ImpzHostContext): Promise<Machine[]> {
  try {
    return await withTimeLimit(ctx.options.clock, answerLimitMs, async (signal) => {
      const imps = await ctx.client.imps.list(undefined, { signal });

      const own = imps.filter((imp) => imp.project === ctx.options.project);

      const machines = await Promise.all(own.map((imp) => readListed(ctx, imp, signal)));

      return machines.flat();
    });
  } catch (error) {
    throw toImpzError(error, ctx.options.token);
  }
}

// An imp that went after the list is left out.
async function readListed(ctx: ImpzHostContext, imp: Imp, signal: AbortSignal): Promise<Machine[]> {
  try {
    const machine = await readMachine(ctx.client, imp, signal);

    return [machine];
  } catch (error) {
    if (isNotFound(error)) {
      return [];
    }

    throw error;
  }
}
