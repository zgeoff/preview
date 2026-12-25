import { labels, runMarker } from '../constants.ts';
import { buildRecordArgs } from '../run/build-exec-args.ts';
import type { ProcessSpec, RunningProcess, SpawnProcess } from '../types.ts';

interface FakeVolume {
  readonly Name: string;
  readonly Labels: Record<string, string>;
}

interface FakeContainer {
  readonly Id: string;
  readonly Name: string;
  readonly State: { Status: string; StartedAt: string };
  readonly Config: { readonly Labels: Record<string, string> };
}

export interface FakeDocker {
  readonly spawn: SpawnProcess;

  // Every command's arguments after `docker`, in order.
  readonly calls: (readonly string[])[];
  readonly specs: ProcessSpec[];
  readonly volumes: Map<string, FakeVolume>;
  readonly containers: Map<string, FakeContainer>;

  // How many processes were killed.
  readonly countKills: () => number;

  // Every later command that starts with these words never answers.
  readonly hang: (words: string) => void;

  // Only the next command that starts with these words fails with this text.
  readonly failOnce: (words: string, stderr: string, exitCode?: number) => void;

  // The next command run in a machine ends by itself with this exit code.
  readonly endOnce: (exitCode: number) => void;

  // Only the next command that starts with these words ends with no exit code, as a signal ends it.
  readonly dropOnce: (words: string) => void;

  // Only the next command that starts with these words never answers. The returned function then
  // applies its effect, as a daemon does that runs a request after its caller gave up.
  readonly holdOnce: (words: string) => () => void;
  readonly heal: () => void;
}

// A stand-in for the `docker` command that keeps its volumes, its containers and the exit codes of
// the commands run in them in memory. A command that it fails or drops leaves no exit code. A command
// it has no rule for succeeds and prints nothing.
export function createFakeDocker(): FakeDocker {
  const volumes = new Map<string, FakeVolume>();
  const containers = new Map<string, FakeContainer>();

  // by run ID, the exit code that a command left in its machine
  const records = new Map<string, number>();

  const calls: (readonly string[])[] = [];
  const specs: ProcessSpec[] = [];
  const hanging: string[] = [];
  const failures: { words: string; stderr: string; exitCode: number }[] = [];
  const drops: string[] = [];
  const holds: { words: string; args: readonly string[] | null }[] = [];
  let nextExitCode = 0;
  let kills = 0;
  let created = 0;

  const answer = (args: readonly string[]): string => {
    const [command, sub] = args;

    if (command === 'volume' && sub === 'create') {
      const name = args.at(-1) ?? '';

      // as Docker, which answers with a volume that has the name already, labels and all
      if (!volumes.has(name)) {
        volumes.set(name, { Name: name, Labels: parseLabels(args) });
      }

      return name;
    }

    if (command === 'volume' && sub === 'ls') {
      const format = readOption(args, '--format');
      const found = [...volumes.values()].filter((volume) => isMatch(args, volume.Labels));

      return found
        .map((volume) =>
          format === undefined ? volume.Name : (volume.Labels[labels.hostPort] ?? ''),
        )
        .join('\n');
    }

    if (command === 'volume' && sub === 'inspect') {
      return JSON.stringify(args.slice(2).map((name) => volumes.get(name)));
    }

    if (command === 'volume' && sub === 'rm') {
      volumes.delete(args[2] ?? '');

      return '';
    }

    if (command === 'ps') {
      return [...containers.values()]
        .filter((container) => isMatch(args, container.Config.Labels))
        .map((container) => container.Id)
        .join('\n');
    }

    if (command === 'container') {
      return JSON.stringify(args.slice(2).map((id) => containers.get(id)));
    }

    if (command === 'create') {
      created += 1;

      const id = `container-${created}`;

      containers.set(id, {
        Id: id,
        Name: readOption(args, '--name') ?? '',
        State: { Status: 'created', StartedAt: '0001-01-01T00:00:00Z' },
        Config: { Labels: parseLabels(args) },
      });

      return id;
    }

    const runID = args.at(-1) ?? '';

    if (args.join(' ') === buildRecordArgs(sub ?? '', runID).join(' ')) {
      const record = records.get(runID);

      records.delete(runID);

      return record === undefined ? '' : `${record}\n`;
    }

    const container = containers.get(args.at(-1) ?? '');

    if (command === 'start' && container !== undefined) {
      container.State.Status = 'running';
      container.State.StartedAt = '2026-01-05T09:00:00Z';
    }

    if (command === 'stop' && container !== undefined) {
      container.State.Status = 'exited';
    }

    if (command === 'rm') {
      containers.delete(args.at(-1) ?? '');
    }

    return '';
  };

  const spawn: SpawnProcess = (spec) => {
    const args = spec.argv.slice(1);
    const line = args.join(' ');

    calls.push(args);
    specs.push(spec);

    if (hanging.some((words) => line.startsWith(words))) {
      return buildHungProcess(() => {
        kills += 1;
      });
    }

    const held = holds.find((hold) => hold.args === null && line.startsWith(hold.words));

    if (held !== undefined) {
      held.args = args;

      return buildHungProcess(() => {
        kills += 1;
      });
    }

    const droppedAt = drops.findIndex((words) => line.startsWith(words));

    if (droppedAt !== -1) {
      drops.splice(droppedAt, 1);

      return buildProcess(spec, '', '', null);
    }

    const at = failures.findIndex((failure) => line.startsWith(failure.words));
    const [failure] = at === -1 ? [] : failures.splice(at, 1);

    if (failure !== undefined) {
      return buildProcess(spec, '', failure.stderr, failure.exitCode);
    }

    const run = args.find((arg) => arg.startsWith(`${runMarker}=`));

    if (run === undefined) {
      return buildProcess(spec, answer(args), '', 0);
    }

    const exitCode = nextExitCode;

    nextExitCode = 0;

    records.set(run.slice(runMarker.length + 1), exitCode);

    return buildProcess(spec, '', '', exitCode);
  };

  return {
    spawn,
    calls,
    specs,
    volumes,
    containers,
    countKills: () => kills,
    hang: (words) => {
      hanging.push(words);
    },
    failOnce: (words, stderr, exitCode = 1) => {
      failures.push({ words, stderr, exitCode });
    },
    endOnce: (exitCode) => {
      nextExitCode = exitCode;
    },
    dropOnce: (words) => {
      drops.push(words);
    },
    holdOnce: (words) => {
      const hold: { words: string; args: readonly string[] | null } = { words, args: null };

      holds.push(hold);

      return () => {
        if (hold.args !== null) {
          answer(hold.args);
        }
      };
    },
    heal: () => {
      hanging.length = 0;
    },
  };
}

function parseLabels(args: readonly string[]): Record<string, string> {
  return Object.fromEntries(
    args.flatMap((arg, index) => {
      const [key = '', ...value] = arg.split('=');

      return args[index - 1] === '--label' ? [[key, value.join('=')]] : [];
    }),
  );
}

function readOption(args: readonly string[], option: string): string | undefined {
  const at = args.indexOf(option);

  return at === -1 ? undefined : args[at + 1];
}

// Whether the labels pass every `--filter label=` of the command.
function isMatch(args: readonly string[], own: Readonly<Record<string, string>>): boolean {
  return args
    .filter((_arg, index) => args[index - 1] === '--filter')
    .every((filter) => {
      const [, key = '', value] = filter.split('=');

      return value === undefined ? Object.hasOwn(own, key) : own[key] === value;
    });
}

function buildHungProcess(onKill: () => void): RunningProcess {
  const exited = Promise.withResolvers<null>();
  const controllers: ReadableStreamDefaultController<Uint8Array>[] = [];

  const buildOpenStream = () =>
    new ReadableStream<Uint8Array>({
      start: (controller) => {
        controllers.push(controller);
      },
    });

  return {
    stdin: null,
    stdout: buildOpenStream(),
    stderr: buildOpenStream(),
    exited: exited.promise,
    kill: () => {
      onKill();

      for (const controller of controllers.splice(0)) {
        controller.close();
      }

      exited.resolve(null);
    },
  };
}

function buildProcess(
  spec: ProcessSpec,
  stdout: string,
  stderr: string,
  exitCode: number | null,
): RunningProcess {
  return {
    stdin:
      spec.hasStdin === true
        ? { write: () => Promise.resolve(), close: () => Promise.resolve() }
        : null,
    stdout: buildStream(stdout),
    stderr: buildStream(stderr),
    exited: Promise.resolve(exitCode),
    kill: () => {},
  };
}

function buildStream(text: string): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start: (controller) => {
      controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    },
  });
}
