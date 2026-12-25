import type { ImpClient } from '@impz/client';
import type { ImpzHostContext } from '../types.ts';
import { writeStop } from './write-stop.ts';

export interface CommandStop {
  readonly ctx: ImpzHostContext;
  readonly name: string;
  readonly runID: string;
  readonly handle: Awaited<ReturnType<ImpClient['openExec']>>;
}

// Kills the command's processes in the machine, and then closes the connection, which alone sends
// only a hangup.
export async function stopCommand(stop: CommandStop): Promise<void> {
  const unstopped = stop.ctx.unstopped.get(stop.name) ?? new Set();

  // recorded before the attempt, so a run that starts while this stop still runs stops it too
  stop.ctx.unstopped.set(stop.name, unstopped.add(stop.runID));

  const isStopped = await writeStop(stop.ctx, stop.name, stop.runID);

  if (isStopped) {
    unstopped.delete(stop.runID);
  } else {
    stop.handle.sendSignal('SIGKILL');
  }

  stop.handle.close();
}
