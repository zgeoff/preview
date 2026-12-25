import { createLock } from './create-lock.ts';
import type { WithLock } from './create-lock.ts';

// What one host keeps between calls.
export interface HostState {
  // One change to a machine at a time.
  readonly withMachine: WithLock;

  // One new port, and one count of awake machines, at a time.
  readonly withAdmission: WithLock;

  // The machines that are on their way up, which count as awake.
  readonly starting: Set<string>;

  // The containers that a stop or a removal may still reach, after it failed or passed its limit.
  // None is started again: the machine gets a new container, so a late effect hits nothing.
  readonly doomed: Set<string>;
}

export function createHostState(): HostState {
  return {
    withMachine: createLock(),
    withAdmission: createLock(),
    starting: new Set(),
    doomed: new Set(),
  };
}
