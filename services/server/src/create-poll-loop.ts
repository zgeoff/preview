import { formatErrorName } from '@stickybeak/previews';
import type { CodeHost, Previews } from '@stickybeak/previews';
import { createBackgroundWork, toSettledResult } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';

export interface PollLoop {
  // Asks for one read of the repo now. One read of a repo runs at a time.
  readonly readRepo: (repo: string) => void;

  // Stops the loop, and waits for the reads in flight.
  readonly stop: () => Promise<void>;
}

export interface PollLoopDependencies {
  readonly previews: Pick<Previews, 'syncPullRequests'>;
  readonly codeHost: Pick<CodeHost, 'listRepos'>;
  readonly clock: Clock;
  readonly log: (message: string) => void;
  readonly everyMs: number;
}

const stopLimitMs = 10_000;

// Reads each allowed repo once an interval, with the repos spread over it. A read waits for no
// other, so a slow repo holds up none.
export function createPollLoop(dependencies: PollLoopDependencies): PollLoop {
  const clock = dependencies.clock;

  const work = createBackgroundWork({
    clock,
    onError: (error, label) => {
      dependencies.log(`the ${label} failed: ${formatErrorName(error)}`);
    },
  });

  const readRepo = (repo: string) => {
    work.run(`read of ${repo}`, () => dependencies.previews.syncPullRequests(repo));
  };

  work.run('poll loop', async (signal) => {
    // a list that fails leaves the last one in use
    let repos: readonly string[] = [];

    while (!signal.aborted) {
      const listed = await toSettledResult(dependencies.codeHost.listRepos());

      if (listed.status === 'fulfilled') {
        repos = listed.value;
      } else {
        dependencies.log(`could not list the repos: ${formatErrorName(listed.reason)}`);
      }

      const gapMs = dependencies.everyMs / Math.max(1, repos.length);

      for (const repo of repos) {
        if (signal.aborted) {
          return;
        }

        readRepo(repo);

        await clock.sleep(gapMs, signal);
      }

      if (repos.length === 0) {
        await clock.sleep(gapMs, signal);
      }
    }
  });

  return {
    readRepo,
    stop: async () => {
      await work.stop(stopLimitMs);
    },
  };
}
