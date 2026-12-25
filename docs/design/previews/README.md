# Previews

- **Decision records:** [0001](../../decisions/0001-the-service-only-deploys-previews.md),
  [0002](../../decisions/0002-machines-sit-behind-a-port.md),
  [0003](../../decisions/0003-a-preview-runs-a-commit.md)

A person or an agent gives the service a pushed commit of a repo, and gets back a URL where that
commit runs. The service starts the repo's Compose stack in a machine of its own, puts the machine
to sleep when nobody uses it, and removes it when its pull request closes or its time runs out. A
repo that the operator allows joins by adding one Compose file, and `stickybeak create
acme/greenhouse --ref main` deploys it.

## Shape

```mermaid
flowchart LR
  caller[CLI or script] -->|"previews.create"| service[preview service]
  browser -->|"opens the link"| service
  github[GitHub] -->|"pull requests, source"| service
  service -->|"MachineHost"| impz[impz adapter]
  service -->|"MachineHost"| docker[Docker adapter]
  impz --> machine[machine with the Compose stack]
  docker --> machine
```

A machine is an isolated Linux computer with its own Docker daemon. A deployment uses one adapter.

| Doc                          | Holds                                                                    |
| ---------------------------- | ------------------------------------------------------------------------ |
| [Repo setup](./repo.md)      | what a repo adds to get previews, and what its stack receives            |
| [Service](./service.md)      | the API, the link, a preview's life, and the server's config             |
| [Machines](./machines.md)    | the `MachineHost` port, how a deploy uses it, and its impz and Docker adapters |
| [GitHub](./github.md)        | reading commits and pull requests, the webhook, and the comment           |

## Decisions

- **The service only deploys previews.** A caller can also read a preview's logs and run commands in
  it. It holds no model budget, no price and no feature of any one app.
  [0001](../../decisions/0001-the-service-only-deploys-previews.md)
- **impz sits behind an adapter.** Someone without impz can run the service.
  [0002](../../decisions/0002-machines-sit-behind-a-port.md)
- **A preview runs any commit that a branch or a tag holds.** A pull request is one way to ask for
  one. [0003](../../decisions/0003-a-preview-runs-a-commit.md)
- **A preview with no pull request expires.** It has a default, the caller can override it, and the
  config caps it.
- **The project is called stickybeak.**
- **The build uses the shared `@zgeoff/*` packages wherever one fits.**

## Designer's calls and assumptions

- **The first release has a Docker adapter beside the impz one.** With one adapter, nothing shows
  that the port is free of impz. A newcomer with only Docker can also try the service. Leaving
  Docker for later would save an adapter, and leave the port untested.
- **A repo's side of the contract says `preview`, and everything else says `stickybeak`.** The
  folder, `x-preview` and the `PREVIEW_` variables name what the repo gets, so its own scripts read
  plainly. The packages are `@stickybeak/<folder>`, and the CLI's command is `stickybeak`.
- **The code has one package per part:** `services/server`, `apps/cli`, `libs/contract`,
  `modules/previews`, `adapters/machine-host-impz`, `adapters/machine-host-docker`,
  `adapters/code-host-github` and `adapters/preview-store-sqlite`. The `previews` module owns every
  port.

- **A gap in a shared package is fixed in that package when other projects would use the fix too.**
  The fake GitHub gains source archives and tags, which any client that downloads a repo needs. Code
  that only previews need stays in this repo.

## Shared packages

| Package | What the build uses it for |
| --- | --- |
| `@zgeoff/orpc-cli` | the CLI's commands, and the snapshot that shows a change to them |
| `@zgeoff/kysely-bun-sqlite` | the preview store |
| `@zgeoff/std` | the clock, `waitUntil` for every wait, and `createBackgroundWork` for deploys |
| `@zgeoff/release-manifest` | checking `release.json` before a release uploads it |
| `@zgeoff/testing` | the fake GitHub, the test clock, and starting the real server in a test |
| `@zgeoff/rig` | the unit tests, and a `docker` lane for the Docker adapter |

## Out of scope

- **Machines on several hosts at once.** One deployment uses one `MachineHost`.
- **A warm disk that new previews start from.** For an app whose image reinstalls its packages on
  every source change, a disk with a full Docker cache cut a deploy from 55 to 38 seconds (one run
  each, 2026-12). `MachineHost.ensure` can take a starting disk later without a change to its
  callers.
- **Previews open to the internet.** The operator puts the service on a private network.
- **MCP tools.** An agent with a shell uses the CLI.
- **A web dashboard.** The CLI lists previews.
