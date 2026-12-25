import type { Clock } from '@zgeoff/std';

class TimeLimitError extends Error {
  constructor(limitMs: number) {
    super(`Docker did not answer within ${limitMs / 1000} seconds`);

    this.name = 'TimeLimitError';
  }
}

// Answers within the limit. At the limit the signal aborts, so the work starts nothing more, and
// the call throws whether or not the work has returned.
export async function withTimeLimit<T>(
  clock: Clock,
  limitMs: number,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const limit = new AbortController();

  const late = Promise.withResolvers<never>();

  const cancel = clock.schedule(() => {
    const error = new TimeLimitError(limitMs);

    limit.abort(error);
    late.reject(error);
  }, limitMs);

  try {
    return await Promise.race([work(limit.signal), late.promise]);
  } finally {
    cancel();
  }
}
