export interface RefusedAnswer {
  readonly status: number;
  readonly headers: Headers;
  readonly text: string;
}

export type RateLimit =
  | { kind: 'none' }

  // `waitMs` is null when GitHub names no time.
  | { kind: 'limited'; waitMs: number | null };

// Whether an answer is a rate limit, and how long GitHub asks to wait.
export function collectRateLimitWait(answer: RefusedAnswer, nowMs: number): RateLimit {
  if (answer.status !== 429 && answer.status !== 403) {
    return { kind: 'none' };
  }

  const retryAfter = answer.headers.get('retry-after');

  if (retryAfter !== null && /^\d+$/u.test(retryAfter)) {
    return { kind: 'limited', waitMs: Number(retryAfter) * 1000 };
  }

  const reset = answer.headers.get('x-ratelimit-reset');

  if (answer.headers.get('x-ratelimit-remaining') === '0' && reset !== null) {
    return { kind: 'limited', waitMs: Math.max(0, Number(reset) * 1000 - nowMs) };
  }

  const isLimit = answer.status === 429 || /rate limit/iu.test(answer.text);

  return isLimit ? { kind: 'limited', waitMs: null } : { kind: 'none' };
}
