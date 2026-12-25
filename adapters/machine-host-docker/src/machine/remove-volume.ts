import { runDocker } from '../cli/run-docker.ts';
import { DockerError } from '../docker-error.ts';
import type { MachineHostContext } from '../types.ts';

export async function removeVolume(
  ctx: MachineHostContext,
  signal: AbortSignal,
  name: string,
): Promise<void> {
  const result = await runDocker(ctx.spawn, { args: ['volume', 'rm', name], signal });

  if (result.exitCode !== 0 && !/no such volume/iu.test(result.stderr)) {
    throw new DockerError(`docker volume rm failed: ${result.stderr.trim()}`, result.stderr);
  }
}
