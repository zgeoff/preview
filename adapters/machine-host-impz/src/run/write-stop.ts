import { isNotFound } from '../client/read-imp.ts';
import { withTimeLimit } from '../client/with-time-limit.ts';
import { stopCommandLimitMs } from '../constants.ts';
import { buildRef } from '../machine/build-ref.ts';
import type { ImpzHostContext } from '../types.ts';
import { buildStopArgv } from './build-exec-argv.ts';

// Kills a command's processes in its machine. Returns false when they may still run. A machine that
// is gone runs nothing.
export async function writeStop(
  ctx: ImpzHostContext,
  name: string,
  runID: string,
): Promise<boolean> {
  try {
    return await withTimeLimit(ctx.options.clock, stopCommandLimitMs, async (signal) => {
      const ref = buildRef(ctx.options.project, name);

      const result = await ctx.client.run(ref, buildStopArgv(runID), { signal });

      return result.code === 0;
    });
  } catch (error) {
    return isNotFound(error);
  }
}
