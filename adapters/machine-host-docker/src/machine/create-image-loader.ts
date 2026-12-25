import { runDocker, runDockerChecked } from '../cli/run-docker.ts';
import { withTimeLimit } from '../cli/with-time-limit.ts';
import { machineImage, pullLimitMs } from '../constants.ts';
import type { MachineHostContext } from '../types.ts';

// `onPull` is called when the image is on its way, started by this call or an earlier one.
export type LoadImage = (signal: AbortSignal, onPull?: () => void) => Promise<void>;

// Pulls the machine image once. A call whose limit passes leaves the pull running, so a slow pull
// ends in the end and a later call finds the image.
export function createImageLoader(ctx: MachineHostContext): LoadImage {
  let pull: Promise<string> | null = null;

  const startPull = async () => {
    try {
      return await withTimeLimit(ctx.clock, pullLimitMs, async (signal) => {
        const output = await runDockerChecked(ctx.spawn, {
          args: ['pull', '--quiet', machineImage],
          signal,
        });

        return output;
      });
    } finally {
      pull = null;
    }
  };

  return async (signal, onPull) => {
    const found = await runDocker(ctx.spawn, {
      args: ['image', 'inspect', '--format', '{{.Id}}', machineImage],
      signal,
    });

    if (found.exitCode === 0) {
      return;
    }

    onPull?.();
    pull ??= startPull();

    await pull;
  };
}
