import type { Previews } from '@stickybeak/previews';
import { formatErrorName } from '@stickybeak/previews';
import { createBackgroundWork } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';

export interface Loops {
  // Stops each loop after its pass in flight ends.
  readonly stop: () => Promise<void>;
}

export interface LoopsDependencies {
  readonly previews: Previews;
  readonly clock: Clock;
  readonly log: (message: string) => void;
}

const minuteMs = 60_000;
const stopLimitMs = 10_000;

// Well inside the minute after which impz puts an unused machine to sleep by default.
const holdEveryMs = 20_000;

// The background passes. Each next pass starts one interval after the last one ended.
export function createLoops(dependencies: LoopsDependencies): Loops {
  const previews = dependencies.previews;

  const table = [
    { name: 'expiry', everyMs: minuteMs, pass: () => previews.endExpired() },
    { name: 'idle sleep', everyMs: minuteMs, pass: () => previews.sleepIdle() },
    { name: 'hold', everyMs: holdEveryMs, pass: () => previews.holdUsed() },
    { name: 'orphan sweep', everyMs: 5 * minuteMs, pass: () => previews.removeOrphanMachines() },
    { name: 'secrets', everyMs: 5 * minuteMs, pass: () => previews.applyChangedSecrets() },
    { name: 'record deletion', everyMs: 60 * minuteMs, pass: () => previews.removeOldRecords() },
  ];

  const work = createBackgroundWork({
    clock: dependencies.clock,
    onError: (error, label) => {
      dependencies.log(`the ${label} loop stopped: ${formatErrorName(error)}`);
    },
  });

  for (const loop of table) {
    work.run(loop.name, async (signal) => {
      for (;;) {
        await dependencies.clock.sleep(loop.everyMs, signal);

        if (signal.aborted) {
          return;
        }

        try {
          await loop.pass();
        } catch (error) {
          dependencies.log(`a ${loop.name} pass failed: ${formatErrorName(error)}`);
        }
      }
    });
  }

  return {
    stop: async () => {
      await work.stop(stopLimitMs);
    },
  };
}
