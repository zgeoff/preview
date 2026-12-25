import type { Machine, PreviewRecord } from '../types.ts';

// When someone last used the preview, through this service or through its URL.
export function pickUsedAtMs(record: PreviewRecord, machine: Machine): number {
  const requestedAtMs = machine.lastRequestAt === null ? 0 : Date.parse(machine.lastRequestAt);

  return Math.max(record.lastUsedAtMs, requestedAtMs);
}
