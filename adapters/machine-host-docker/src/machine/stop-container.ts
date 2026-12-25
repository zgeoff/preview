import { runDockerChecked } from '../cli/run-docker.ts';
import { stopGraceSeconds } from '../constants.ts';
import type { HostState } from '../core/create-host-state.ts';
import type { MachineHostContext } from '../types.ts';

export async function stopContainer(
  ctx: MachineHostContext,
  state: HostState,
  signal: AbortSignal,
  id: string,
): Promise<void> {
  const wasDoomed = state.doomed.has(id);

  // marked before the call goes out, so a call that never returns leaves the mark
  state.doomed.add(id);

  await runDockerChecked(ctx.spawn, {
    args: ['stop', '-t', String(stopGraceSeconds), id],
    signal,
  });

  state.unanswered.delete(id);

  if (!wasDoomed) {
    state.doomed.delete(id);
  }
}
