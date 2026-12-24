# Machines

- **Decision records:** [0002](../../decisions/0002-machines-sit-behind-a-port.md)

A machine is an isolated Linux computer that holds one preview's Compose stack. The service asks for
machines through one port, `MachineHost`, and runs the same Compose commands in each. An adapter
knows how to make a machine, reach it and put it to sleep, and knows nothing of Compose or GitHub.

## Shape

```mermaid
flowchart LR
  deploy --> ensure["ensure: machine awake"]
  ensure --> source["run: unpack source"]
  source --> up["run: docker compose up"]
  up --> probe["GET the machine's URL"]
  ensure -->|"no-room"| sleep["sleep an idle preview"]
  sleep --> ensure
```

## Contracts

```ts
const result = await machines.ensure({
  name: 'greenhouse-k3f9x2',
  port: 8080,
  secrets: ['mail'],
});
// → { kind: 'awake', machine: { name: 'greenhouse-k3f9x2', url: 'https://greenhouse-k3f9x2.…', … } }
//   or { kind: 'no-room' }
```

```ts
// The previews module. Adapters: impz, Docker, and an in-memory fake for tests.
interface MachineHost {
  // Makes the machine when it's missing, wakes it when it sleeps, and brings its port and secrets
  // to the spec. Calling it twice makes one machine.
  ensure(spec: MachineSpec): Promise<
    { kind: 'awake'; machine: Machine } | { kind: 'no-room' } | { kind: 'unknown' }
  >;

  // Every machine this deployment made, and no other.
  list(): Promise<Machine[]>;

  // Frees the machine's memory and keeps its disk.
  sleep(name: string): Promise<{ kind: 'asleep' } | { kind: 'refused'; reason: string }>;

  // Deletes the machine and its disk. Idempotent.
  remove(name: string): Promise<void>;

  // Runs a command as root in an awake machine. The command's environment holds what the stack
  // needs to use each secret.
  run(name: string, command: MachineCommand): Promise<RunningCommand | { kind: 'not-awake' }>;
}

interface MachineSpec {
  name: string; // lower-case letters, digits and hyphens, at most 31 characters
  port: number; // the machine port that `url` reaches
  secrets: string[]; // names that the adapter's config defines
}

interface Machine {
  name: string;
  state: 'awake' | 'asleep';
  url: string; // the same for the machine's life
  lastRequestAt: string | null; // null when the host can't see requests
}

interface MachineCommand {
  argv: string[];
  env?: Record<string, string>;
  stdin?: ReadableStream<Uint8Array>;
  signal?: AbortSignal; // stops the command
}

interface RunningCommand {
  kind: 'started';
  output: AsyncIterable<{ stream: 'stdout' | 'stderr'; bytes: Uint8Array }>;
  exitCode: Promise<number | null>; // null when a signal ended it, or the connection dropped
}
```

```ts
// services/server: the `machines` section of the config file.
type MachinesConfig = ImpzConfig | DockerConfig;

interface ImpzConfig {
  kind: 'impz';
  url: string;
  tokenFile: string;
  project: string; // the impz project that holds every machine. Default: 'previews'
  image: string; // an image already on the impz host
  memoryMiB?: number; // default 1024
  maxMemoryMiB?: number; // default 2048
  secrets?: Record<string, { impzSecret: string }>;
}

interface DockerConfig {
  kind: 'docker';
  allowPrivileged: true; // the operator accepts the risk under Accepted risks
  maxAwake?: number; // default 2
  secrets?: Record<string, { variable: string; valueFile: string }>;
}
```

## Constraints

Every adapter:

- A machine has a running Docker daemon, Docker Compose and `tar` before `ensure` returns `awake`.
- `url` works in a browser as a secure context, so an app's `Secure` cookies and passkeys work.
- When a call may have gone out and no answer came, `ensure` returns `unknown`, and the service calls it
  again.
- `run` never wakes a machine.
- An adapter refuses to start when a repo's config names a secret that the adapter's config doesn't
  define, and the message names both.
- One contract test suite runs against the fake and both adapters.

A deploy, in order:

1. Read `preview/compose.yaml` at the commit, and check `x-preview`.
2. `ensure` the machine.
3. When the machine ran an earlier deploy, run `docker compose down --volumes --remove-orphans` there.
4. Replace the source folder with the commit's files, streamed through `stdin`.
5. Run `docker compose up --detach --build --wait`.
6. Request the health path at `url` until it answers 2xx or 3xx. Follow no redirect.

Room:

- On `no-room`, the service puts its least recently used idle preview to sleep and calls `ensure`
  again. A preview used in the last 5 minutes isn't idle.
- When no preview is idle, a deploy stays `queued` and tries again every 15 seconds. A wake answers
  `machine-no-room`.
- The service sleeps and deletes only machines that `list` returns.

impz:

- Every machine sits in the configured project, and the adapter's token reaches only that project.
- Every machine gets the `public` egress policy before anything runs in it, so it reaches the
  internet and no private address.
- A secret is a grant of the named impz secret. The value never enters the machine: impz sets a
  placeholder variable and adds the credential to the request on its way out.
- `RAM_BUDGET_EXCEEDED` becomes `no-room`.
- Machines stay out of impz's backups.
- The adapter refuses to start when impz has no HTTPS domain.

Docker:

- A machine is a privileged container that runs its own Docker daemon, with a named volume for that
  daemon's data.
- `url` is `http://<name>.localhost:<host port>`. The adapter picks a free host port when it makes the
  machine, records it on the container, and publishes it on `127.0.0.1` alone.
- To sleep, the adapter stops the container. To wake it, the adapter starts it and waits up to 60
  seconds for its Docker daemon.
- `ensure` returns `no-room` when `maxAwake` machines are awake.
- A secret's value is in the environment of each `run`, so the preview's code can read it.
- `lastRequestAt` is null.

## Decisions

- **The core reaches machines only through `MachineHost`.** impz's names, errors and client stay in its
  adapter. [0002](../../decisions/0002-machines-sit-behind-a-port.md)

## Designer's calls and assumptions

- **The port hands out a machine that can run commands.** The other cut hands the adapter a whole
  Compose stack. Each adapter would then need its own build, log and command code.
- **Docker runs inside a container of its own.** Running each stack on the operator's own Docker
  daemon needs no privileged container, and two previews would then clash over container names and
  ports.
- **This repo publishes the machine image for impz:** impz's base image plus Docker Compose. The base
  has no Compose, and a download on each boot adds a way for a deploy to fail.
- **Assumes impz can hold several builds at once.** Three builds side by side, each in 1 GiB with 2
  virtual CPUs, took 67 to 78 seconds, against 55 for one alone (one run, 2026-12). The builder
  repeats this through the adapter with 5. When one runs out of memory, the builder raises
  `memoryMiB` and records the result in the PR.
- **Assumes a sleeping impz machine resumes its containers.** One answered over HTTPS 3.7 seconds
  after the request that woke it (one run, 2026-12). The builder checks it in the contract suite. A
  failure there still recovers, because a wake starts a stack that doesn't answer.
- **Assumes a stopped Docker machine keeps its images and volumes.** After a stop and a start, the
  inner daemon took 17 seconds to come back, and `docker compose up` restored the stack (one run,
  2026-12). The builder checks a volume's data in the contract suite. When data is lost, the adapter
  pauses the container instead, which keeps its memory in use.

## Accepted risks

- **On Docker, a preview's code can take over the operator's computer.** A privileged container is no
  security boundary. It reaches the operator, who may not notice, so the adapter refuses to start
  until the config sets `allowPrivileged`, and the setup guide says to list only repos whose every
  contributor they trust.
- **On Docker, a preview in use can fall asleep.** The host sees no requests, so only opens, commands
  and log reads count as use. The person sees the page stop, and the link wakes it.

## Builder decides

- How an adapter finds its own machines, such as by a label.
- The folder in the machine that holds the source.
- How the adapter keeps the Docker container's port and name together.

## Out of scope

- A machine that a preview shares with another preview.
- Copying a running preview.
