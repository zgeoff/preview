import { minuteMs } from './constants.ts';

const unitMs = new Map([
  ['m', minuteMs],
  ['h', 60 * minuteMs],
  ['d', 24 * 60 * minuteMs],
]);

// '90m', '24h' or '3d' as milliseconds, or null for any other text.
export function parseDuration(text: string): number | null {
  const parts = /^(?<count>[1-9]\d{0,5})(?<unit>[mhd])$/u.exec(text)?.groups;
  const unit = unitMs.get(parts?.['unit'] ?? '');

  return unit === undefined ? null : Number(parts?.['count']) * unit;
}
