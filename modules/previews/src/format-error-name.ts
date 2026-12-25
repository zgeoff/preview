// A caught error's name and code for a log, and never its message, which can carry a command's
// output or a secret.
export function formatErrorName(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'an unknown error';
  }

  return 'code' in error && typeof error.code === 'string'
    ? `${error.name} (${error.code})`
    : error.name;
}
