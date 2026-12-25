# Service

- **Decision records:** [0001](../../decisions/0001-the-service-only-deploys-previews.md),
  [0003](../../decisions/0003-a-preview-runs-a-commit.md)

The service keeps one record per preview and moves it from a commit to a running URL. A caller
drives it through one API, and the CLI calls the same API. A person opens a link, which deploys or
wakes the preview and then redirects to it.

## Shape

```mermaid
flowchart LR
  pull[pull request] --> waiting
  create["previews.create"] --> queued
  waiting -->|"link or previews.open"| queued
  queued -->|"machine has room"| building
  building --> ready
  building --> failed
  ready <-->|"idle, opened"| asleep
  ready -->|"closed, expired or end"| ended
```

## Contracts

```sh
stickybeak create acme/greenhouse --ref main --expires-in 3d
# → { "previewID": "pv_k3f9x2", "status": "queued", "linkURL": "https://…/open/pv_k3f9x2", … }
stickybeak wait pv_k3f9x2
# → { "previewID": "pv_k3f9x2", "status": "ready", "url": "https://greenhouse-k3f9x2.…", … }
stickybeak logs pv_k3f9x2 --service web --tail 50
stickybeak run pv_k3f9x2 db -- psql -U app -c 'select count(*) from plants'
# → { "exitCode": 0, "stdout": "…", "stderr": "", "isTruncated": false }
```

```ts
// libs/contract, as oRPC procedures. `@zgeoff/orpc-cli` generates a command from each, such as
// `stickybeak create`. `wait` and `logs` are written by hand: one calls again until the preview
// settles, and the other streams.
interface PreviewsAPI {
  // Makes a preview and starts its first deploy.
  create(input: CreatePreview): Promise<Preview>;
  get(input: { previewID: string }): Promise<Preview>;

  // Newest first. Leaves out ended previews unless `includeEnded` is true.
  list(input: { repo?: string; pullRequest?: number; includeEnded?: boolean }): Promise<Preview[]>;

  // Makes the preview run its commit: deploys it, wakes it, or retries the deploy or wake that
  // failed. Changes nothing when the app answers and runs `commit`.
  open(input: { previewID: string }): Promise<Preview>;

  // Returns when the status is neither queued nor building, or after 60 seconds with the status it
  // has then. The CLI calls it again until it settles.
  wait(input: { previewID: string }): Promise<Preview>;

  // Deploys again with empty volumes. With `ref`, first moves a preview that has no pull request.
  // Without it, runs the preview's `commit` again. `commit` needs `ref`, as in CreatePreview.
  redeploy(input: { previewID: string; ref?: string; commit?: string }): Promise<Preview>;

  // Sets the expiry to `expiresIn` from now, which is at most the cap.
  extend(input: { previewID: string; expiresIn: Duration }): Promise<Preview>;

  // Ends the preview and deletes its machine. Ending an ended preview changes nothing.
  end(input: { previewID: string }): Promise<Preview>;

  // The newest deploy's build output, or one Compose service's log.
  logs(input: ReadLogs): AsyncIterable<LogLine>;

  // Runs a command in a running container of one Compose service, for up to 10 minutes.
  run(input: { previewID: string; service: string; argv: string[] }): Promise<RunResult>;
}

type Duration = string; // a whole number and a unit: '90m', '24h' or '3d'

type CreatePreview = {
  repo: string; // 'acme/greenhouse'
  // A branch or a tag, resolved once. A branch wins over a tag of the same name, and
  // 'refs/tags/v1' names the tag. A SHA is refused.
  ref: string;
  commit?: string; // a full SHA in that ref's history, to deploy in place of the ref's newest
  expiresIn?: Duration;
};

interface Preview {
  previewID: string;
  repo: string;
  source: { kind: 'pull-request'; number: number } | { kind: 'ref'; ref: string };
  status: 'waiting' | 'queued' | 'building' | 'ready' | 'asleep' | 'failed' | 'ended';
  commit: string; // what the next deploy runs
  deployedCommit: string | null; // what the newest successful deploy ran
  linkURL: string;
  url: string | null; // the app's own origin; null until a machine exists
  failure: { step: DeployStep; message: string } | null; // null unless status is 'failed'
  createdAt: string;
  expiresAt: string | null; // null for a pull request's preview
}

type DeployStep = 'read-compose' | 'start-machine' | 'send-source' | 'build' | 'health' | 'wake';

type ReadLogs = {
  previewID: string;
  source: { kind: 'build' } | { kind: 'service'; service: string };
  tail?: number; // default 200, at most 5000
  follow?: boolean; // ends when the deploy ends, the machine sleeps or the preview ends
};
type LogLine = { at: string; text: string };

// stdout and stderr keep the first 1 MiB of each
type RunResult = { exitCode: number; stdout: string; stderr: string; isTruncated: boolean };

// The typed errors, each with the procedures that return it.
type PreviewError =
  | { kind: 'preview-not-found' } // all that take a previewID
  | { kind: 'preview-ended' } // open, redeploy, extend, run, and logs of a Compose service
  | { kind: 'repo-not-allowed'; repo: string } // create
  | { kind: 'ref-not-found'; ref: string } // create, redeploy
  | { kind: 'commit-not-in-ref'; commit: string; ref: string } // create, redeploy
  | { kind: 'compose-file-missing'; commit: string } // create, redeploy
  | { kind: 'expiry-over-cap'; cap: Duration } // create, extend
  | { kind: 'follows-pull-request' } // redeploy with a ref, and extend, on a pull request's preview
  | { kind: 'busy'; status: 'queued' | 'building' } // redeploy, run, and logs of a Compose service
  | { kind: 'not-running' } // run and logs of a Compose service: no build yet, or their wake failed
  | { kind: 'service-not-found'; services: string[] } // run and logs
  | { kind: 'machine-no-room' } // open, run and logs, when a wake finds no room
  | { kind: 'github-unavailable' } // create, redeploy
  | { kind: 'run-interrupted' }; // run, when the command hit 10 minutes or its connection dropped
```

The link is for a browser, and a script can follow it too:

```http
GET /open/pv_k3f9x2

302 Location: <url>     the preview runs `commit` and answers
202                     a page with the status and the end of the build log, which reloads itself
502                     the deploy or the wake failed: a page with the reason and a retry button
410                     the preview ended
404                     no such preview

POST /open/pv_k3f9x2    the retry button. It calls `previews.open`

303 Location: /open/pv_k3f9x2
```

```ts
// services/server: a YAML file that `--config` names, parsed once by a strict schema.
interface ServerConfig {
  apiListen: string; // the API and the links. Default: '127.0.0.1:8417'
  publicURL: string; // the origin that starts every link
  databasePath: string;
  tokens: { name: string; sha256: string }[]; // who may call the API; the hash is lower-case hex
  // 'acme/greenhouse', or 'acme/*' for every repo of that owner. The exact name wins
  repos: { name: string; secrets?: string[] }[];
  expiry?: { default: Duration; cap: Duration }; // default 24h and 7d
  idleAfter?: Duration; // default 30m
  github: GitHubConfig; // in github.md
  machines: MachinesConfig; // in machines.md
}
```

## Constraints

Status:

- The service derives a preview's status from its record, its newest deploy and its machine. The
  first of these that holds wins: `ended`, `building`, `queued`, `failed` for the current `commit`,
  `waiting` when `commit` isn't what runs, `asleep`, `ready`.
- A pull request's preview starts as `waiting`, and its first open deploys it. A push moves it back
  to `waiting` and leaves the old commit running until the next open.
- `create` starts a deploy at once.
- A machine host may put a machine to sleep, or wake it, without being asked. The service reads
  `asleep` and `ready` from the host, and keeps no copy of them.

Deploys:

- Each preview runs one deploy, wake or sleep at a time. Work on one preview never waits for work on
  another, except for room on the machine host.
- `open` during a deploy joins it and starts nothing.
- A deploy finishes on the commit it started with. When `commit` moved meanwhile, the preview is
  `waiting`, whether the deploy passed or failed.
- When a preview ends during its deploy, the service stops the deploy and deletes the machine.
- A deploy that has no machine after 15 minutes in the queue fails at `start-machine`. One that the
  host refuses for want of disk fails at once, because putting a preview to sleep frees no disk.
- A build that runs for 15 minutes fails at `build`. An app that hasn't passed its health check 2
  minutes after its build fails at `health`.
- Before each step, the service saves the deploy's commit, the step, and whether the deploy was
  already interrupted. Each step can run twice with the same result.
- When the service stops during a deploy, or loses its connection to a command, it runs the deploy
  once more from its first step. A second interruption fails the deploy.
- The service keeps the last 1 MiB of the newest deploy's build output, and serves it after a
  failure, a sleep or an end.

Sleep and wake:

- The service puts a preview that nobody used for `idleAfter` to sleep. An open, a `run`, a log read
  and a request that the machine host reports each count as use. The service puts no preview to
  sleep in the middle of one. The machine host may do it sooner.
- `open` checks the app's health before it answers that a preview is ready. When the app doesn't
  answer within 5 seconds, `open` treats the preview as asleep. This repairs a stack that stayed
  down after the host woke its machine.
- A retry after a failed wake wakes the preview again and keeps its volumes. `redeploy` starts
  afresh.
- `open`, `run` and a service log read wake a sleeping preview.
- To wake a preview, the service calls `ensure`, runs `docker compose up --detach --wait`, which
  keeps the volumes and starts any container that is down, and checks the app's health. When the app
  isn't healthy after 60 seconds, the preview is `failed` at `wake`.

End:

- A preview ends when its pull request closes, when a push removes its Compose file, when
  `expiresAt` passes, when the config no longer allows its repo, or on `end`.
- The service records the end before it deletes the machine, so no late result revives the preview.
  An ended preview never reopens. A reopened pull request gets a new one.
- Every 5 minutes, and when it starts, the service deletes each of its machines that no live preview
  owns. This finishes an end that failed halfway.
- After `end` on an open pull request's preview, the pull request gets a new preview at its next
  push, or when it closes and reopens.
- The service deletes an ended preview's record after 30 days, once its pull request is closed.
- When the service starts, it ends each preview whose repo the config no longer allows. For each
  preview whose repo's secrets changed, it calls `ensure` with the new list, which revokes what the
  config dropped, and then puts the machine to sleep. The next open applies the change to the stack.

Release:

- The repo commits a snapshot of the API contract and one of the CLI, and CI fails when either is
  stale.
- Each release attaches a `release.json` that passes the `@zgeoff/release-manifest` schema.
- The API speaks oRPC's own protocol under `/rpc`, on the same listener as the links.
- Each release publishes a container image of the server, the machine image for impz, and the server
  and the CLI as npm packages. An operator who uses Docker machines runs the server from npm, on the
  computer that holds them.
- The server is one process with one writable folder for its database. An operator runs one copy of
  it, and a second copy refuses to start on the same database.
- A new version of the server starts while the previews of the old one keep running.
- `GET /health` answers 200 once the server can reach its machine host, and needs no token.

Access:

- Every API call needs a bearer token whose SHA-256 is in `tokens`. A call without one gets `401`
  and learns nothing about which previews exist.
- A link needs no token. Whoever can reach `apiListen` and knows a link can deploy, wake and view
  that preview, and read its build log.
- The link does nothing for a request that a browser marks as anything but a page of its own, such
  as an image or a frame.
- The link's pages show build output and failures as text, and run no script from them.
- `publicURL` is `https`, unless its host is loopback.
- The retry button sends a `POST`, which the service refuses unless the browser marks it
  `Sec-Fetch-Site: same-origin`.
- The service never logs a token, a secret or a command's output.

## Decisions

- **The first open deploys a pull request's preview, and a push deploys nothing.** Most previews are
  never opened: people opened 2 in a sample of 31 pull requests (2026-12). A slow build is the
  repo's to speed up.

## Designer's calls and assumptions

- **The service doesn't count how many previews run.** The machine host knows how much room it has,
  and a second count here would drift from it.
- **`run` and `logs` are the only tools into a stack.** With them a caller can query any database
  that ships its own client, so the service needs no database feature.
- **`create` takes a ref, and a SHA only beside one.** GitHub serves a fork's commits through the
  parent repo by their SHA. The service checks the SHA against the ref's history, so a fork's code
  never runs with the repo's secrets. A commit that no branch or tag holds any more can't be
  previewed until someone pushes a branch for it.
- **The defaults are 24 hours, 7 days and 30 minutes.** Each is a config value.
- **State is in one SQLite file.** One process writes it, and every machine it names is disposable.
- **One token can do everything, on every preview.** A token per preview would let an operator hand
  an agent one preview, and nobody has asked for that. The agents that use this service can already
  push code to the repos it deploys.

## Accepted risks

- **Someone on the private network opens a preview they weren't sent.** They see invented data in a
  throwaway app. The operator sees the deploy in the log and can end it.
- **A preview falls asleep during a long pause.** The person notices, and opening the link wakes it
  with its data.
- **An operator's repo is renamed, and someone else in the organization takes the old name.** If the
  App covers that new repo, it gets the secrets that the config gives the name. The operator updates
  the config when renaming a repo that has secrets.
- **A program that follows links deploys a preview.** It must be on the private network and hold the
  link. The code is already trusted, and the preview goes back to sleep.
- **A push that breaks the build takes the working preview with it.** The next open removes the old
  stack before it builds the new commit. The person sees the failure, and a fix or a preview of the
  older commit brings it back.
- **A lost database orphans every preview.** The service deletes their machines on its next pass,
  and the next open of a pull request's new link deploys again. A caller creates the others again.

## Builder decides

- The store's port and its tables, and how work waits in the queue.
- The HTTP status of each typed error.
- The look and the wording of the pages.
- Which log lines the service writes.

## Out of scope

- Accounts and roles.
- A preview that follows a branch. A caller moves it with `redeploy --ref`.
