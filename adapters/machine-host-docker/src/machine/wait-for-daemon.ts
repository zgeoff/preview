import { parseContainers } from '../cli/parse-containers.ts';
import { runDocker, runDockerChecked } from '../cli/run-docker.ts';
import { daemonRetryMs } from '../constants.ts';
import { DockerError } from '../docker-error.ts';
import type { MachineHostContext } from '../types.ts';

// Returns once the Docker daemon inside the machine answers.
export async function waitForDaemon(
  ctx: MachineHostContext,
  signal: AbortSignal,
  id: string,
): Promise<void> {
  for (;;) {
    const info = await runDocker(ctx.spawn, { args: ['exec', id, 'docker', 'info'], signal });

    if (info.exitCode === 0) {
      return;
    }

    const inspected = await runDockerChecked(ctx.spawn, {
      args: ['container', 'inspect', id],
      signal,
    });

    const [container] = parseContainers(inspected);

    if (container?.isRunning !== true) {
      const logs = await runDocker(ctx.spawn, { args: ['logs', '--tail', '20', id], signal });

      throw new DockerError('the machine stopped before its Docker daemon answered', logs.stderr);
    }

    await ctx.clock.sleep(daemonRetryMs, signal);

    signal.throwIfAborted();
  }
}
