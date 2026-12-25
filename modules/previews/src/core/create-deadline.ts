import type { Clock } from '@zgeoff/std';

export interface Deadline {
  // Aborts at the limit, or when the parent signal aborts.
  readonly signal: AbortSignal;
  readonly isExpired: () => boolean;
  readonly cancel: () => void;
}

export function createDeadline(clock: Clock, limitMs: number, parent?: AbortSignal): Deadline {
  const limit = new AbortController();

  const cancel = clock.schedule(() => {
    limit.abort();
  }, limitMs);

  return {
    signal: parent === undefined ? limit.signal : AbortSignal.any([parent, limit.signal]),
    isExpired: () => limit.signal.aborted,
    cancel,
  };
}
