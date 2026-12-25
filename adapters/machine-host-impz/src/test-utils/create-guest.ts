import type { TestExec, TestExecHandler, TestExit } from '@impz/testing';

export interface GuestRun {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

export interface Guest {
  readonly exec: TestExecHandler;

  // The commands that ran, without the script around each.
  readonly runs: GuestRun[];

  // How many stops reached the machine.
  readonly countStops: () => number;

  // How many more times the Docker daemon gives no answer.
  readonly setDaemonDown: (times: number) => void;

  // Each later stop fails, and its command runs on.
  readonly failStops: (isFailing: boolean) => void;

  // The signals that impz passed to the commands.
  readonly signals: number[];
}

const killed: TestExit = { code: 137, signal: 9 };

// Answers the commands of the imps as a machine with Docker would. `echo`, `cat`, `env`, `false` and
// `sleep` act as they do on Linux, `die` ends by a signal, `vanish` drops the connection, and every
// other command succeeds. A script that stops a command ends it.
export function createGuest(): Guest {
  const runs: GuestRun[] = [];
  const signals: number[] = [];

  const running = new Map<string, () => void>();
  const stopped = new Set<string>();

  let daemonDown = 0;
  let stops = 0;
  let isStopFailing = false;

  const runCommand = async (run: TestExec, runID: string): Promise<TestExit> => {
    const argv = run.argv.slice(5);

    runs.push({ argv, env: run.env });

    run.onSignal((signal) => {
      signals.push(signal);
    });

    if (stopped.has(runID)) {
      return { code: 143 };
    }

    const [program, ...rest] = argv;

    if (program === 'echo') {
      run.stdout.write(`${rest.join(' ')}\n`);
    }

    if (program === 'cat') {
      for await (const chunk of run.stdin) {
        run.stdout.write(chunk);
      }
    }

    if (program === 'vanish') {
      run.drop();
    }

    if (program === 'sleep' || program === 'vanish') {
      const end = Promise.withResolvers<TestExit>();

      running.set(runID, () => {
        end.resolve(killed);
      });

      return end.promise;
    }

    if (program === 'die') {
      return killed;
    }

    return { code: program === 'false' ? 1 : 0 };
  };

  return {
    exec: (run) => {
      const script = run.argv[2] ?? '';
      const runID = run.argv[4] ?? '';

      if (script.includes('cgroup.kill')) {
        stops += 1;

        if (isStopFailing) {
          return { code: 1 };
        }

        stopped.add(runID);
        running.get(runID)?.();

        return { code: 0 };
      }

      if (script.startsWith('docker info')) {
        daemonDown -= 1;

        return { code: daemonDown >= 0 ? 1 : 0 };
      }

      return runCommand(run, runID);
    },
    runs,
    signals,
    countStops: () => stops,
    setDaemonDown: (times) => {
      daemonDown = times;
    },
    failStops: (isFailing) => {
      isStopFailing = isFailing;
    },
  };
}
