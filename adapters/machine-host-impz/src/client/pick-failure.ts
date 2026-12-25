import { ExecError, ORPCError, OperationError } from '@impz/client';

export type Failure =
  | { kind: 'no-room'; of: 'memory' | 'disk' }
  | { kind: 'refused'; code: string; message: string }

  // The request may have reached impz, and no answer says what it did.
  | { kind: 'no-answer'; message: string };

const unansweredCodes: ReadonlySet<string> = new Set([
  'BAD_GATEWAY',
  'GATEWAY_TIMEOUT',
  'SERVICE_UNAVAILABLE',
  'CLOSED',
  'CONNECTION_CLOSED',
  'RESTARTING',
  'UNREACHABLE',
]);

// What an error from impz's client says happened.
export function pickFailure(error: unknown): Failure {
  const message = error instanceof Error ? error.message : String(error);

  if (!(
    error instanceof ORPCError ||
    error instanceof OperationError ||
    error instanceof ExecError
  )) {
    return { kind: 'no-answer', message };
  }

  const code = String(error.code);

  if (code === 'RAM_BUDGET_EXCEEDED') {
    return { kind: 'no-room', of: 'memory' };
  }

  if (code === 'DISK_FULL') {
    return { kind: 'no-room', of: 'disk' };
  }

  return unansweredCodes.has(code)
    ? { kind: 'no-answer', message: `${code}: ${message}` }
    : { kind: 'refused', code, message };
}
