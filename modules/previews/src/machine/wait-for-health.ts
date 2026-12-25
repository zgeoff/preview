import { openProbeMs, probeRetryMs } from '../constants.ts';
import { createDeadline } from '../core/create-deadline.ts';
import type { PreviewsDependencies } from '../types.ts';
import { probeHealth } from './probe-health.ts';

export interface HealthTarget {
  readonly url: string;
  readonly health: string;
  readonly deadlineMs: number;
  readonly signal: AbortSignal;
}

// Asks until the app is healthy, or the deadline or the signal ends the wait.
export async function waitForHealth(
  dependencies: PreviewsDependencies,
  target: HealthTarget,
): Promise<boolean> {
  const clock = dependencies.clock;

  for (;;) {
    const remainingMs = target.deadlineMs - clock.now();

    if (remainingMs <= 0 || target.signal.aborted) {
      return false;
    }

    const limitMs = Math.min(openProbeMs, remainingMs);
    const request = createDeadline(clock, limitMs, target.signal);

    const isHealthy = await probeHealth(dependencies, target, request.signal);

    request.cancel();

    if (isHealthy) {
      return true;
    }

    await clock.sleep(probeRetryMs, target.signal);
  }
}
