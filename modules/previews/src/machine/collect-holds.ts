import type { Machine, PreviewRecord } from '../types.ts';
import { pickUsedAtMs } from './pick-used-at-ms.ts';

interface HoldFacts {
  readonly records: readonly PreviewRecord[];
  readonly machines: readonly Machine[];
  readonly nowMs: number;
  readonly idleForMs: number;
}

interface Hold {
  readonly machineName: string;
  readonly forMs: number;
}

// The awake previews that someone used within `idleForMs`, each with the time it has left.
export function collectHolds(facts: HoldFacts): Hold[] {
  const awake = new Map(
    facts.machines
      .filter((machine) => machine.state === 'awake')
      .map((machine) => [machine.name, machine]),
  );

  return facts.records.flatMap((record) => {
    const machine = awake.get(record.machineName);

    if (machine === undefined || record.end !== null) {
      return [];
    }

    const forMs = pickUsedAtMs(record, machine) + facts.idleForMs - facts.nowMs;

    return forMs > 0 ? [{ machineName: record.machineName, forMs }] : [];
  });
}
