import { isNotFound } from '../client/read-imp.ts';
import { toImpzError } from '../client/to-impz-error.ts';
import { withTimeLimit } from '../client/with-time-limit.ts';
import { answerLimitMs } from '../constants.ts';
import type { ImpzHostContext } from '../types.ts';
import { buildRef } from './build-ref.ts';

// Keeps impz's own idle timeout from putting the imp to sleep. impz counts a hold in whole seconds,
// and a hold of 0 would release the last one.
export async function holdMachine(
  ctx: ImpzHostContext,
  name: string,
  forMs: number,
): Promise<void> {
  const ref = buildRef(ctx.options.project, name);
  const seconds = Math.max(1, Math.ceil(forMs / 1000));

  try {
    await withTimeLimit(ctx.options.clock, answerLimitMs, (signal) =>
      ctx.client.imps.hold({ name: ref, seconds }, { signal }),
    );
  } catch (error) {
    if (!isNotFound(error)) {
      throw toImpzError(error, ctx.options.token);
    }
  }
}
