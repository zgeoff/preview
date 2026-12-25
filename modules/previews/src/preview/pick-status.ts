import type { PreviewStatus } from '@stickybeak/contract';
import type { Machine, PreviewRecord } from '../types.ts';

export interface StatusFacts {
  readonly record: PreviewRecord;
  readonly machine: Machine | undefined;
  readonly isWaking: boolean;
}

// The first status that holds wins.
export function pickStatus(facts: StatusFacts): PreviewStatus {
  const record = facts.record;

  if (record.end !== null) {
    return 'ended';
  }

  if (record.work !== null) {
    return record.work.phase === 'building' ? 'building' : 'queued';
  }

  if (record.failure?.commit === record.commit) {
    return 'failed';
  }

  if (record.stackCommit !== record.commit || facts.machine === undefined) {
    return 'waiting';
  }

  return facts.machine.state === 'asleep' || facts.isWaking ? 'asleep' : 'ready';
}
