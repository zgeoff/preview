import { isNotFound, readImp } from '../client/read-imp.ts';
import { toImpzError } from '../client/to-impz-error.ts';
import { withTimeLimit } from '../client/with-time-limit.ts';
import { answerLimitMs } from '../constants.ts';
import type { ImpzHostContext } from '../types.ts';
import { buildRef } from './build-ref.ts';

export async function removeMachine(ctx: ImpzHostContext, name: string): Promise<void> {
  const ref = buildRef(ctx.options.project, name);

  try {
    await withTimeLimit(ctx.options.clock, answerLimitMs, async (signal) => {
      const imp = await readImp(ctx.client, ref, signal);

      if (imp === null) {
        return;
      }

      try {
        // the ID too, so the call never deletes a replacement under the same name
        await ctx.client.imps.remove({ name: ref, id: imp.id }, { signal });
      } catch (error) {
        if (!isNotFound(error)) {
          throw error;
        }
      }
    });
  } catch (error) {
    throw toImpzError(error, ctx.options.token);
  }

  // a kept key would replay the create of the imp that is now gone
  ctx.retryKeys.delete(name);
  ctx.unstopped.delete(name);
}
