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

  // The containers, by ID, whose start got no answer. It may still land, so each counts as awake
  // until Docker answers a start, a stop or a removal of that container.
  readonly unanswered: Set<string>;

  // The containers, by ID, and the volumes, by name, that a stop or a removal may still reach, after
  // it failed or passed its limit. None is used again: the machine gets a new one, so a late effect
  // hits nothing.
  readonly doomed: Set<string>;
}

export function createHostState(): HostState {
  return {
    withMachine: createLock(),
    withAdmission: createLock(),
    starting: new Set(),
    unanswered: new Set(),
    doomed: new Set(),
  };
}
