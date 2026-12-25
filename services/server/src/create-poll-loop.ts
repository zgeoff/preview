import { formatErrorName } from '@stickybeak/previews';
import type { CodeHost, Previews } from '@stickybeak/previews';
import { createBackgroundWork, toSettledResult } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';
import { collectUnreadRepos } from './collect-unread-repos.ts';
import type { ListedPreview } from './collect-unread-repos.ts';

export interface PollLoop {
  // Asks for one read of the repo now. One read of a repo runs at a time.
  readonly readRepo: (repo: string) => void;

  // Stops the loop, and waits for the reads in flight.
  readonly stop: () => Promise<void>;
}

export interface PollLoopDependencies {
  readonly previews: Pick<Previews, 'syncPullRequests'> & {
    readonly list: () => Promise<readonly ListedPreview[]>;
  };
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

  // what `stop` waits for with no limit, because a read that outlived it would find the store closed
  const running = new Set<Promise<void>>();

  const run = (label: string, task: (signal: AbortSignal) => Promise<void>) => {
    work.run(label, async (signal) => {
      const done = task(signal);

      running.add(done);

      try {
        await done;
      } finally {
        running.delete(done);
      }
    });
  };

  const readRepo = (repo: string) => {
    run(`read of ${repo}`, () => dependencies.previews.syncPullRequests(repo));
  };

  // A repo that drops out of the list is read no more, so its previews would stay without a word.
  const logUnreadRepos = async (repos: readonly string[]) => {
    const previews = await toSettledResult(dependencies.previews.list());

    if (previews.status === 'rejected') {
      dependencies.log(`could not list the previews: ${formatErrorName(previews.reason)}`);

      return;
    }

    for (const unread of collectUnreadRepos(previews.value, repos)) {
      dependencies.log(
        `the App no longer reaches ${unread.repo}, so these previews won't end when their pull requests close: ${unread.previewIDs.join(', ')}. Give the App the repo again, or end each with \`stickybeak end <preview ID>\``,
      );
    }
  };

  let isLoggingUnread = false;

  // On its own, so a machine host that never answers holds up no read, and one at a time. Not in what
  // `stop` waits for with no limit, because that host would hold up the stop too.
  const startUnreadLog = (repos: readonly string[]) => {
    if (isLoggingUnread) {
      return;
    }

    isLoggingUnread = true;

    work.run('check for repos that are no longer read', async () => {
      try {
        await logUnreadRepos(repos);
      } finally {
        isLoggingUnread = false;
      }
    });
  };

  // Spreads the reads over the interval, and starts the first at once.
  const readRepos = async (repos: readonly string[], signal: AbortSignal) => {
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
  };

  run('poll loop', async (signal) => {
    // a list that fails leaves the last one in use
    let repos: readonly string[] = [];

    while (!signal.aborted) {
      const listed = await toSettledResult(dependencies.codeHost.listRepos());

      if (listed.status === 'fulfilled') {
        repos = listed.value;
      } else {
        dependencies.log(`could not list the repos: ${formatErrorName(listed.reason)}`);
      }

      const reading = readRepos(repos, signal);

      if (listed.status === 'fulfilled' && !signal.aborted) {
        startUnreadLog(repos);
      }

      await reading;
    }
  });

  return {
    readRepo,
    stop: async () => {
      // the abort first, so the loop starts no more reads
      const stopped = work.stop(stopLimitMs);

      await Promise.allSettled(running);

      await stopped;
    },
  };
}
