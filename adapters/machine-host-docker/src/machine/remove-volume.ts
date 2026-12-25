import { runDocker } from '../cli/run-docker.ts';
import type { HostState } from '../core/create-host-state.ts';
import { DockerError } from '../docker-error.ts';
import type { MachineHostContext } from '../types.ts';

export async function removeVolume(
  ctx: MachineHostContext,
  state: HostState,
  signal: AbortSignal,
  name: string,
): Promise<void> {
  const wasDoomed = state.doomed.has(name);

  // marked before the call goes out, so a call that never returns leaves the mark
  state.doomed.add(name);

  const result = await runDocker(ctx.spawn, { args: ['volume', 'rm', name], signal });

  if (result.exitCode !== 0 && !/no such volume/iu.test(result.stderr)) {
    throw new DockerError(`docker volume rm failed: ${result.stderr.trim()}`, result.stderr);
  }

  // an earlier removal that got no answer may still land, so its name stays marked
  if (!wasDoomed) {
    state.doomed.delete(name);
  }
}
