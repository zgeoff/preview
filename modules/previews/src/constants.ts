export const minuteMs = 60_000;

// How long a deploy waits for a machine.
export const queueLimitMs = 15 * minuteMs;
export const queueRetryMs = 15_000;
export const buildLimitMs = 15 * minuteMs;
export const healthLimitMs = 2 * minuteMs;
export const wakeLimitMs = 60_000;
export const hostAnswerLimitMs = 60_000;
export const openProbeMs = 5000;
export const probeRetryMs = 1000;
export const unknownRetryMs = 1000;
export const runLimitMs = 10 * minuteMs;
export const waitLimitMs = 60_000;
export const followCheckMs = 15_000;
export const roomIdleMs = 5 * minuteMs;
export const recordKeepMs = 30 * 24 * 60 * minuteMs;
export const outputLimitBytes = 1024 * 1024;
export const defaultTailLines = 200;
export const composeFilePath = 'preview/compose.yaml';
export const sourceFolder = '/srv/preview';
