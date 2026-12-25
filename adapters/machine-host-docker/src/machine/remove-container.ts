import { runDocker } from '../cli/run-docker.ts';
import type { HostState } from '../core/create-host-state.ts';
import { DockerError } from '../docker-error.ts';
import type { MachineHostContext } from '../types.ts';

// Deletes a container and its anonymous volumes. Its named volumes stay.
export async function removeContainer(
  ctx: MachineHostContext,
  state: HostState,
  signal: AbortSignal,
  id: string,
): Promise<void> {
  // marked before the call goes out, so a call that never returns leaves the mark
  state.doomed.add(id);

  const result = await runDocker(ctx.spawn, { args: ['rm', '--force', '--volumes', id], signal });

  if (result.exitCode !== 0 && !/no such container/iu.test(result.stderr)) {
    throw new DockerError(`docker rm failed: ${result.stderr.trim()}`, result.stderr);
  }

  state.unanswered.delete(id);
  state.doomed.delete(id);
}
