import type { LogLine } from '@stickybeak/contract';

const stamped =
  /^(?<at>\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)) ?(?<text>.*)$/u;

// One line of `docker compose logs --timestamps`. A line with no time takes `nowMs`.
export function parseLogLine(line: string, nowMs: number): LogLine {
  const parts = stamped.exec(line)?.groups;

  return parts === undefined
    ? { at: new Date(nowMs).toISOString(), text: line }
    : { at: parts['at'] ?? '', text: parts['text'] ?? '' };
}
