// A port method for a fake: the work runs at once, and a throw becomes a rejection.
export function makeAsync<TArgs extends unknown[], TResult>(
  work: (...args: TArgs) => TResult,
): (...args: TArgs) => Promise<TResult> {
  return (...args) =>
    new Promise((resolve) => {
      resolve(work(...args));
    });
}
