interface Runner {
  isWanted: boolean;
  done: Promise<void>;
}

// Runs the work of one key at a time. A call during a run asks for one more run after it.
export function createCoalescedRunner(
  work: (key: string) => Promise<void>,
): (key: string) => Promise<void> {
  const running = new Map<string, Runner>();

  const runWanted = async (key: string, state: Runner): Promise<void> => {
    try {
      while (state.isWanted) {
        state.isWanted = false;

        await work(key);
      }
    } finally {
      running.delete(key);
    }
  };

  return (key) => {
    const current = running.get(key);

    if (current !== undefined) {
      current.isWanted = true;

      return current.done;
    }

    const state: Runner = { isWanted: true, done: Promise.resolve() };

    running.set(key, state);

    state.done = runWanted(key, state);

    return state.done;
  };
}
