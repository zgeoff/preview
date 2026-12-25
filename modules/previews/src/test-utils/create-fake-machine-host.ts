import type { Machine, MachineCommand, MachineHost, MachineSpec, OutputChunk } from '../types.ts';
import { makeAsync } from './make-async.ts';

interface FakeRun {
  readonly name: string;
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly stdin: string | null;
}

// How one command behaves. A hanging command runs until the caller's signal aborts it.
interface FakeBehaviour {
  readonly stdout?: string;
  readonly stderr?: string;
  readonly exitCode?: number | null;
  readonly hangs?: boolean;

  // The connection fails before the command starts.
  readonly throws?: string;
}

export interface FakeMachineHost extends MachineHost {
  readonly runs: FakeRun[];

  // The commands that ended because their caller stopped them.
  readonly stopped: FakeRun[];
  readonly specs: MachineSpec[];
  readonly removed: string[];
  readonly holds: { readonly name: string; readonly forMs: number }[];

  // Gives each later command its behaviour. Undefined keeps the default.
  readonly setBehaviour: (pick: (run: FakeRun) => FakeBehaviour | undefined) => void;

  // Gives only the next command that holds the word this behaviour.
  readonly setBehaviourOnce: (word: string, behaviour: FakeBehaviour) => void;
  readonly setMaxAwake: (count: number) => void;
  readonly setDiskFull: (isFull: boolean) => void;
  readonly setUnknownEnsures: (count: number) => void;
  readonly setRemoveFailure: (isFailing: boolean) => void;

  // The next `ensure` never answers, or throws.
  readonly holdNextEnsure: () => void;
  readonly failNextEnsure: () => void;
  readonly setLastRequest: (name: string, at: string) => void;

  // How many times `list` was called.
  readonly countLists: () => number;

  // The next `list` throws.
  readonly failNextList: () => void;

  // The next `list` takes what the host has now, and answers once the returned function is called.
  readonly holdNextList: () => () => void;

  // The next `remove` deletes nothing until the returned function is called.
  readonly holdNextRemove: () => () => void;
  readonly setSleepRefusal: (isRefusing: boolean) => void;

  // What the host does on its own, without being asked.
  readonly setState: (name: string, state: Machine['state']) => void;
}

interface FakeMachine {
  state: Machine['state'];
  lastRequestAt: string | null;
}

export interface FakeMachineHostOptions {
  readonly buildURL?: (name: string) => string;
}

export function createFakeMachineHost(options: FakeMachineHostOptions = {}): FakeMachineHost {
  const buildURL = options.buildURL ?? ((name: string) => `https://${name}.machines.test`);

  const machines = new Map<string, FakeMachine>();

  const runs: FakeRun[] = [];
  const stopped: FakeRun[] = [];
  const specs: MachineSpec[] = [];
  const removed: string[] = [];
  const holds: { name: string; forMs: number }[] = [];
  let once: { readonly word: string; readonly behaviour: FakeBehaviour } | null = null;
  let pickBehaviour: ((run: FakeRun) => FakeBehaviour | undefined) | null = null;
  let maxAwake = Number.POSITIVE_INFINITY;
  let isDiskFull = false;
  let unknownEnsures = 0;
  let isRemoveFailing = false;
  let nextEnsure: 'answer' | 'hold' | 'fail' = 'answer';
  let lists = 0;
  let isNextListFailing = false;
  let heldList: Promise<void> | null = null;
  let heldRemove: Promise<void> | null = null;
  let isSleepRefused = false;

  const toMachine = (name: string, machine: FakeMachine): Machine => ({
    name,
    state: machine.state,
    url: buildURL(name),
    lastRequestAt: machine.lastRequestAt,
  });

  const countAwake = () => [...machines.values()].filter((m2) => m2.state === 'awake').length;

  return {
    runs,
    stopped,
    specs,
    removed,
    holds,
    setBehaviour: (pick) => {
      pickBehaviour = pick;
    },
    setBehaviourOnce: (word, behaviour) => {
      once = { word, behaviour };
    },
    setMaxAwake: (count) => {
      maxAwake = count;
    },
    setDiskFull: (isFull) => {
      isDiskFull = isFull;
    },
    setUnknownEnsures: (count) => {
      unknownEnsures = count;
    },
    setRemoveFailure: (isFailing) => {
      isRemoveFailing = isFailing;
    },
    setLastRequest: (name, at) => {
      const machine = machines.get(name);

      if (machine !== undefined) {
        machine.lastRequestAt = at;
      }
    },
    setState: (name, state) => {
      const machine = machines.get(name);

      if (machine !== undefined) {
        machine.state = state;
      }
    },
    holdNextEnsure: () => {
      nextEnsure = 'hold';
    },
    failNextEnsure: () => {
      nextEnsure = 'fail';
    },
    countLists: () => lists,
    failNextList: () => {
      isNextListFailing = true;
    },
    holdNextList: () => {
      const release = Promise.withResolvers<void>();

      heldList = release.promise;

      return () => {
        release.resolve();
      };
    },
    holdNextRemove: () => {
      const release = Promise.withResolvers<void>();

      heldRemove = release.promise;

      return () => {
        release.resolve();
      };
    },
    setSleepRefusal: (isRefusing) => {
      isSleepRefused = isRefusing;
    },
    ensure: async (spec) => {
      specs.push(spec);

      const planned = nextEnsure;

      nextEnsure = 'answer';

      if (planned === 'fail') {
        throw new Error('the host connection dropped');
      }

      if (planned === 'hold') {
        await new Promise<never>(() => {});
      }

      if (unknownEnsures > 0) {
        unknownEnsures -= 1;

        return { kind: 'unknown' };
      }

      const existing = machines.get(spec.name);

      if (existing === undefined && isDiskFull) {
        return { kind: 'no-room', of: 'disk' };
      }

      if (existing?.state !== 'awake' && countAwake() >= maxAwake) {
        return { kind: 'no-room', of: 'memory' };
      }

      const machine = existing ?? { state: 'awake', lastRequestAt: null };

      machine.state = 'awake';

      machines.set(spec.name, machine);

      return { kind: 'awake', machine: toMachine(spec.name, machine) };
    },
    list: async () => {
      lists += 1;

      if (isNextListFailing) {
        isNextListFailing = false;
        throw new Error('the host did not answer');
      }

      const listed = [...machines].map(([name, machine]) => toMachine(name, machine));
      const held = heldList;

      heldList = null;

      await held;

      return listed;
    },
    sleep: makeAsync((name) => {
      if (isSleepRefused) {
        return { kind: 'refused' as const, reason: 'the machine is busy' };
      }

      const machine = machines.get(name);

      if (machine !== undefined) {
        machine.state = 'asleep';
      }

      return { kind: 'asleep' as const };
    }),
    hold: makeAsync((name, forMs) => {
      holds.push({ name, forMs });
    }),
    remove: async (name) => {
      const held = heldRemove;

      heldRemove = null;

      await held;

      if (isRemoveFailing) {
        throw new Error('the host did not answer');
      }

      removed.push(name);
      machines.delete(name);
    },
    run: async (name, command) => {
      const machine = machines.get(name);

      if (machine === undefined) {
        return { kind: 'not-found' };
      }

      machine.state = 'awake';

      const run = await readRun(name, command);

      runs.push(run);

      const isOnce = once !== null && run.argv.includes(once.word);
      const planned = isOnce ? once?.behaviour : pickBehaviour?.(run);

      once = isOnce ? null : once;

      const behaviour = planned ?? buildDefaultBehaviour(run);

      if (behaviour.throws !== undefined) {
        throw new Error(behaviour.throws);
      }

      if (behaviour.hangs === true) {
        command.signal?.addEventListener('abort', () => {
          stopped.push(run);
        });
      }

      return buildRunningCommand(behaviour, command.signal);
    },
  };
}

async function readRun(name: string, command: MachineCommand): Promise<FakeRun> {
  const stdin = command.stdin === undefined ? null : await new Response(command.stdin).text();

  return { name, argv: command.argv, env: command.env ?? {}, stdin };
}

// `echo` and `false` act as they do on Linux, also inside `compose exec`. Every other command
// succeeds and prints nothing.
function buildDefaultBehaviour(run: FakeRun): FakeBehaviour {
  const at = run.argv.indexOf('exec');
  const argv = at === -1 ? run.argv : run.argv.slice(at + 3);

  if (argv[0] === 'echo') {
    return { stdout: `${argv.slice(1).join(' ')}\n` };
  }

  return { exitCode: argv[0] === 'false' ? 1 : 0 };
}

function buildRunningCommand(behaviour: FakeBehaviour, signal: AbortSignal | undefined) {
  const stopped = Promise.withResolvers<null>();

  if (signal?.aborted === true) {
    stopped.resolve(null);
  }

  signal?.addEventListener('abort', () => {
    stopped.resolve(null);
  });

  const finished = behaviour.exitCode === undefined ? 0 : behaviour.exitCode;

  return {
    kind: 'started' as const,
    output: streamOutput(behaviour, stopped.promise),
    exitCode:
      behaviour.hangs === true || signal?.aborted === true
        ? stopped.promise
        : Promise.resolve(finished),
  };
}

async function* streamOutput(
  behaviour: FakeBehaviour,
  stopped: Promise<null>,
): AsyncGenerator<OutputChunk, void, undefined> {
  const encoder = new TextEncoder();

  if (behaviour.stdout !== undefined) {
    yield { stream: 'stdout', bytes: encoder.encode(behaviour.stdout) };
  }

  if (behaviour.stderr !== undefined) {
    yield { stream: 'stderr', bytes: encoder.encode(behaviour.stderr) };
  }

  if (behaviour.hangs === true) {
    await stopped;
  }
}
