export type WithLock = <T>(key: string, work: () => Promise<T>) => Promise<T>;

// Runs the work of one key in turn.
export function createLock(): WithLock {
  const tails = new Map<string, Promise<unknown>>();

  return async (key, work) => {
    const earlier = tails.get(key) ?? Promise.resolve();
    const turn = Promise.withResolvers<null>();
    const tail = Promise.all([earlier, turn.promise]);

    tails.set(key, tail);

    try {
      await earlier;

      return await work();
    } finally {
      turn.resolve(null);

      if (tails.get(key) === tail) {
        tails.delete(key);
      }
    }
  };
}
