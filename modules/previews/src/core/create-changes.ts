// Tells the waiters of one preview that something about it changed.
export interface Changes {
  readonly subscribe: (id: string, wake: () => void) => () => void;
  readonly notify: (id: string) => void;
}

export function createChanges(): Changes {
  const listeners = new Map<string, Set<() => void>>();

  return {
    subscribe: (id, wake) => {
      const set = listeners.get(id) ?? new Set();

      set.add(wake);
      listeners.set(id, set);

      return () => {
        set.delete(wake);

        if (set.size === 0 && listeners.get(id) === set) {
          listeners.delete(id);
        }
      };
    },
    notify: (id) => {
      for (const wake of listeners.get(id) ?? []) {
        wake();
      }
    },
  };
}
