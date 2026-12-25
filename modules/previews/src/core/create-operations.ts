import type { WakeOutcome } from '../types.ts';

export type OperationKind = 'deploy' | 'wake' | 'sleep';

export interface Operation {
  readonly kind: OperationKind;
  readonly done: Promise<WakeOutcome>;
}

export interface Operations {
  readonly find: (id: string) => Operation | undefined;

  // Starts the one deploy, wake or sleep of a preview. The caller checks that none runs.
  readonly start: (
    id: string,
    kind: OperationKind,
    work: (signal: AbortSignal) => Promise<WakeOutcome>,
  ) => Promise<WakeOutcome>;

  // Runs a short decision about one preview, after each earlier one for it.
  readonly withDecision: <T>(id: string, decide: () => Promise<T>) => Promise<T>;

  // Counts a command or a log read, so nothing puts the preview to sleep in the middle of it.
  readonly addUse: (id: string) => () => void;
  readonly collectBusyIDs: () => Set<string>;
  readonly abort: (id: string) => void;

  // Aborts every operation, and resolves once each has returned.
  readonly stopAll: () => Promise<void>;
}

interface Running extends Operation {
  readonly controller: AbortController;
}

export function createOperations(): Operations {
  const running = new Map<string, Running>();
  const decisions = new Map<string, Promise<unknown>>();
  const uses = new Map<string, number>();

  return {
    find: (id) => running.get(id),
    start: (id, kind, work) => {
      const controller = new AbortController();

      const runWork = async (): Promise<WakeOutcome> => {
        // lets `running` hold this operation before the work can end
        await Promise.resolve();

        try {
          return await work(controller.signal);
        } finally {
          running.delete(id);
        }
      };

      const done = runWork();

      running.set(id, { kind, done, controller });

      return done;
    },
    withDecision: async (id, decide) => {
      const earlier = decisions.get(id) ?? Promise.resolve();
      const turn = Promise.withResolvers<undefined>();
      const tail = Promise.all([earlier, turn.promise]);

      decisions.set(id, tail);

      try {
        await earlier;

        return await decide();
      } finally {
        turn.resolve(undefined);

        if (decisions.get(id) === tail) {
          decisions.delete(id);
        }
      }
    },
    addUse: (id) => {
      uses.set(id, (uses.get(id) ?? 0) + 1);

      return () => {
        const left = (uses.get(id) ?? 1) - 1;

        if (left === 0) {
          uses.delete(id);
        } else {
          uses.set(id, left);
        }
      };
    },
    collectBusyIDs: () => new Set([...running.keys(), ...uses.keys()]),
    abort: (id) => {
      running.get(id)?.controller.abort();
    },
    stopAll: async () => {
      const pending = [...running.values()];

      for (const operation of pending) {
        operation.controller.abort();
      }

      await Promise.allSettled(pending.map((operation) => operation.done));
    },
  };
}
