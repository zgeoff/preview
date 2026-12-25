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
// → { kind: 'awake', machine: { name: 'greenhouse-k3f9x2', url: 'https://…', … } }
//   or { kind: 'no-room', of: 'memory' }
```

```ts
// The previews module. Adapters: impz, Docker, and an in-memory fake for tests.
interface MachineHost {
  // Makes the machine when it's missing, wakes or restarts it when it isn't running, and brings its
  // port and secrets to the spec. Calling it twice makes one machine. `unknown` means that the call
  // may have gone out and no answer came.
  ensure(spec: MachineSpec): Promise<
    | { kind: 'awake'; machine: Machine }
    | { kind: 'no-room'; of: 'memory' | 'disk' }
    | { kind: 'unknown' }
  >;

  // Every machine this deployment made, and no other.
  list(): Promise<Machine[]>;

  // Frees the machine's memory and keeps its disk. Idempotent.
  sleep(name: string): Promise<{ kind: 'asleep' } | { kind: 'refused'; reason: string }>;

  // Deletes the machine and its disk. Idempotent, and throws when the machine may still exist.
  remove(name: string): Promise<void>;

  // Runs a command as root in a machine, and may wake it. The command's environment holds what the
  // stack needs to use each secret.
  run(name: string, command: MachineCommand): Promise<RunningCommand | { kind: 'not-found' }>;
}

interface MachineSpec {
  name: string; // 3 to 31 lower-case letters, digits and single hyphens, with a letter first
  port: number; // the machine port that `url` reaches
  secrets: string[]; // names that the adapter's config defines
}

interface Machine {
  name: string;
  state: 'awake' | 'asleep'; // 'asleep' covers every state but running
  url: string; // the same for the machine's life
  lastRequestAt: string | null; // null before the first request, or when the host can't see them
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

  // Null when the caller stopped the command, the connection dropped or the machine went away. A
  // command that a signal ended inside the machine may report 128 plus the signal's number.
  exitCode: Promise<number | null>;
}
```

```ts
// services/server: the `machines` section of the config file.
type MachinesConfig = ImpzConfig | DockerConfig;

interface ImpzConfig {
  kind: 'impz';
  url: string;
  tokenFile: string;
  project: string; // the impz project that holds every machine, and nothing else
  image: string; // an image already on the impz host
  memoryMiB?: number; // default 1024
  maxMemoryMiB?: number; // default 2048
  secrets?: Record<string, { impzSecret: string }>;
}

interface DockerConfig {
  kind: 'docker';
  deployment: string; // marks this deployment's containers
  allowPrivileged: true; // the operator accepts the risk under Accepted risks
  maxAwake?: number; // default 2
  secrets?: Record<string, { variable: string; valueFile: string }>;
}
```

## Constraints

Every adapter:

- A machine has a running Docker daemon, Docker Compose and `tar` before `ensure` returns `awake`.
- `url` works in a browser as a secure context, so an app's `Secure` cookies and passkeys work.
- When `ensure` returns `unknown`, the service calls it again.
- `list` returns only machines in the configured `project` or `deployment`. The service deletes each
  one that it doesn't know, so two deployments on one host need two names. Neither key has a
  default.
- When the caller of `run` aborts or its connection drops, the adapter stops the command, so a
  repeated deploy never meets the build of the last one.
- `ensure` keeps `url` and the disk when the port or the secrets change. The source folder sits on
  that disk, so the next deploy can take down the stack that the last one started.
- The server refuses to start when a repo's config names a secret that the `machines` section
  doesn't define, and the message names both.
- `ensure`, `list`, `sleep` and `remove` each answer or throw within 60 seconds, and so does the start
  of `run`. A host that goes silent then holds up no other work on the preview.
- One contract test suite runs against the fake and both adapters. CI runs it for impz against the
  test server in `@impz/testing`, and for Docker in a test lane of its own. The builder also runs
  the released server image once against a real impz host, checks the 2 timings under impz and a
  request that uses a secret from inside a Compose service, and puts the results in the PR.
- A machine's name is the repo's name, cleaned up and cut short, and the end of the preview's ID.

A deploy, in order:

1. Read `preview/compose.yaml` at the commit, and check `x-preview`.
2. `ensure` the machine.
3. When the machine ran an earlier deploy, run `docker compose down --volumes --remove-orphans`
   there.
4. Replace the source folder with the commit's files, streamed through `stdin`.
5. Run `docker compose up --detach --build --wait`.
6. Request the health path at `url` until it answers 2xx or 3xx. Follow no redirect. Set `health` as
   the path of `url`, so a value such as `//example.com` can't change the host.

Room:

- On `no-room` of memory, the service puts its least recently used idle preview to sleep and calls
  `ensure` again. A preview used in the last 5 minutes isn't idle.
- When no preview is idle, a deploy stays `queued` and tries again every 15 seconds. A wake answers
  `machine-no-room`.
- The service sleeps and deletes only machines that `list` returns.

impz:

- Every machine sits in the configured project, and the adapter's token reaches only that project.
- Every machine gets the `public` egress policy before anything runs in it, and joins no impz
  private network, so it reaches the internet and no private address. A granted secret is the one
  exception: impz sends its requests wherever the operator pointed that secret.
- A secret is a grant of the named impz secret. The value never enters the machine. impz sets a
  placeholder variable, and adds the credential to each request that goes through its proxy.
- impz's `RAM_BUDGET_EXCEEDED` becomes `no-room` of memory, and `DISK_FULL` becomes `no-room` of
  disk.
- impz puts an idle machine to sleep after its own idle timeout, and wakes one on any request to its
  URL. The adapter leaves both alone.
- The number of virtual CPUs and the size of the disk are impz's defaults.
- Machines stay out of impz's backups.
- The adapter refuses to start when impz has no HTTPS domain.
- On an impz host with 10 GiB free, 5 previews of a stack that takes 50 seconds to build alone all
  become ready within 2 minutes when they are asked for at once.
- A sleeping preview's app answers within 10 seconds of a request to its link.

Docker:

- A machine is a privileged container that runs its own Docker daemon, with a named volume for that
  daemon's data.
- `url` is `http://<name>.localhost:<host port>`. The adapter picks a free host port when it makes
  the machine, records it on the container, and publishes it on `127.0.0.1` alone.
- To sleep, the adapter stops the container. To wake it, the adapter starts it and waits up to 60
  seconds for its Docker daemon.
- When the port changes, the adapter replaces the container and keeps its name, host port and
  volume.
- The server refuses to start with this adapter when `apiListen` or `publicURL` isn't loopback,
  because a preview's URL opens only on the computer that runs it.
- `ensure` returns `no-room` of memory when `maxAwake` machines are awake.
- A secret's value is in the environment of each `run`, so the preview's code can read it.
- `lastRequestAt` is null.

## Decisions

- **The core reaches machines only through `MachineHost`.** impz's names, errors and client stay in
  its adapter. Only the server, which reads the config and builds the adapter, knows which one runs.
  [0002](../../decisions/0002-machines-sit-behind-a-port.md)

## Designer's calls and assumptions

- **The port hands out a machine that can run commands.** If the port took a whole Compose stack,
  each adapter would need its own build, log and command code.
- **Docker runs inside a container of its own.** Running each stack on the operator's own Docker
  daemon needs no privileged container, and two previews would then clash over container names and
  ports.
- **This repo publishes the machine image for impz.** It is impz's base image plus Docker Compose.
  The base has no Compose, and a download on each boot adds a way for a deploy to fail.
- **Nothing limits how many builds run at once.** One preview took 55 seconds from nothing to ready,
  and 5 side by side took 93 to 99, each in 1 GiB with 2 virtual CPUs (one run each, 2026-12). A
  queue would make the fifth wait for the other 4.

## Accepted risks

- **On Docker, a preview's code can take over the computer that runs it.** A privileged container is
  no security boundary, and the operator may not notice. The adapter refuses to start until the
  config sets `allowPrivileged`. The setup guide says to use a computer or a virtual machine that
  holds nothing else, unless the operator would run the repo's code on their own computer anyway.
- **On Docker, a preview in use can fall asleep.** The host sees no requests, so only opens,
  commands and log reads count as use. The person sees the page stop, and the link wakes it.
- **Pull requests left open fill the disk.** Each keeps its machine's disk until it closes. The
  operator sees new deploys fail for want of disk, and ends old previews.
- **On impz, a command fails when it prints faster than the network can carry its output.** impz's
  HTTPS address closes the connection of a reader that falls about 16 MiB behind. The deploy or
  command then shows as interrupted, though it may have worked. To avoid this, print less or write to
  a file.
- **A stopped command can live on in its container.** Stopping `run` ends the Compose command in the
  machine, but Docker leaves the command's process running in the service's container. The refusal
  says so, and a redeploy ends that process.
- **Previews on impz share a parent domain.** An app that sets a cookie for that domain sends it to
  its neighbours. Each preview runs code that the operator already trusts.

## Builder decides

- How the Docker adapter marks its containers, such as with a label.
- The folder in the machine that holds the source.
- How the adapter keeps the Docker container's port and name together.

## Out of scope

- A machine that a preview shares with another preview.
- Copying a running preview.
