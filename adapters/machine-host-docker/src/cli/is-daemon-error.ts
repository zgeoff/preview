// Whether the error came from the daemon itself, and not from a `docker` command that lost it.
export function isDaemonError(text: string): boolean {
  return /^Error response from daemon:/mu.test(text);
}
