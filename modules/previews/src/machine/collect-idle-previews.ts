import type { Machine, PreviewRecord } from '../types.ts';

export interface IdleFacts {
  readonly records: readonly PreviewRecord[];
  readonly machines: readonly Machine[];

  // The previews with a deploy, wake, sleep, command or log read in progress.
  readonly busyIDs: ReadonlySet<string>;
  readonly nowMs: number;
  readonly idleForMs: number;
}

// The awake previews that nobody used for `idleForMs`, least recently used first.
export function collectIdlePreviews(facts: IdleFacts): PreviewRecord[] {
  const awake = new Map(
    facts.machines
      .filter((machine) => machine.state === 'awake')
      .map((machine) => [machine.name, machine]),
  );

  return facts.records
    .flatMap((record) => {
      const machine = awake.get(record.machineName);

      if (
        machine === undefined ||
        record.end !== null ||
        record.work !== null ||
        facts.busyIDs.has(record.id)
      ) {
        return [];
      }

      const requestedAtMs = machine.lastRequestAt === null ? 0 : Date.parse(machine.lastRequestAt);
      const usedAtMs = Math.max(record.lastUsedAtMs, requestedAtMs);

      return facts.nowMs - usedAtMs >= facts.idleForMs ? [{ record, usedAtMs }] : [];
    })
    .toSorted((left, right) => left.usedAtMs - right.usedAtMs)
    .map((entry) => entry.record);
}
