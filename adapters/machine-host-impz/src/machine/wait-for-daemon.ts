import { daemonRetryMs } from '../constants.ts';
import type { ImpzHostContext } from '../types.ts';

const readyScript =
  'docker info > /dev/null 2>&1 && docker compose version > /dev/null 2>&1 && command -v tar > /dev/null';

// Returns once the Docker daemon and Compose answer inside the machine, and `tar` is there.
export async function waitForDaemon(
  ctx: ImpzHostContext,
  ref: string,
  signal: AbortSignal,
): Promise<void> {
  for (;;) {
    signal.throwIfAborted();

    const result = await ctx.client.run(ref, ['sh', '-c', readyScript], { signal });

    if (result.code === 0) {
      return;
    }

    await ctx.options.clock.sleep(daemonRetryMs, signal);
  }
}
