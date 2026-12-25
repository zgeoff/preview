// How long `ensure`, `list`, `sleep`, `remove` and the start of `run` each take at most.
export const answerLimitMs = 60_000;

// How long stopping a command inside its machine takes at most.
export const stopCommandLimitMs = 30_000;
export const daemonRetryMs = 500;
export const creatingRetryMs = 500;

// The output a command can print ahead of its reader before impz's client gives the command up.
export const maxUnreadBytes = 32 * 1024 * 1024;
