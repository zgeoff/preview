import { match } from 'ts-pattern';
import { ImpzError } from '../impz-error.ts';
import { pickFailure } from './pick-failure.ts';

// The adapter's own error for a failed call. Its message holds impz's code and message, and never
// the token.
export function toImpzError(error: unknown, token: string): ImpzError {
  if (error instanceof ImpzError) {
    return error;
  }

  const message = match(pickFailure(error))
    .with({ kind: 'no-room', of: 'memory' }, () => 'impz refused: RAM_BUDGET_EXCEEDED')
    .with({ kind: 'no-room', of: 'disk' }, () => 'impz refused: DISK_FULL')
    .with({ kind: 'refused' }, (refused) => `impz refused: ${refused.code}: ${refused.message}`)
    .with({ kind: 'no-answer' }, (lost) => `impz gave no answer: ${lost.message}`)
    .exhaustive();

  return new ImpzError(message.replaceAll(token, '[token]'));
}
