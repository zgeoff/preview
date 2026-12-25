<div align="center">
  <h1>stickybeak</h1>

  <p>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>
</div>

**stickybeak** gives you preview environments on your own hardware. Add one Compose file to a repo,
and any pushed commit can run at a link that you can open and an agent can poke around in. Idle
previews sleep until someone wants them. Each one gets a machine of its own, on the Docker of one
computer or on an [impz](https://github.com/zgeoff/impz) host.

To deploy your first preview, follow [Run stickybeak with Docker](./docs/guides/run-with-docker.md)
or [Run stickybeak with impz](./docs/guides/run-with-impz.md).

## Packages

- [`@stickybeak/server`](./services/server/README.md): the preview service, also released as the
  image `ghcr.io/zgeoff/stickybeak`.
- [`@stickybeak/cli`](./apps/cli/README.md): the `stickybeak` command.

## Quick start

```sh
bun install
bun run test:e2e services/server/e2e/journey-preview.test.ts
```

## Checks

```sh
bun run audit
bun run deadcode
bun run format:check
bun run lint:full
bun run typecheck
bun run test
bun run test:e2e services/server/e2e/journey-preview.test.ts
bun run test:e2e services/server/e2e/journey-release-packages.test.ts
bun run ci:images:check
bun run test:docker services/server/e2e/journey-docker.docker.test.ts
bun run check:docs
```

## Layout

- `apps/cli/`: the `stickybeak` command.
- `services/server/`: the preview service.
- `modules/previews/`: the preview rules.
- `adapters/code-host-github/`: reading commits and pull requests from GitHub, and commenting on
  them.
- `adapters/machine-host-docker/`: machines as privileged containers on Docker.
- `adapters/machine-host-impz/`: machines as imps on an impz host.
- `adapters/preview-store-sqlite/`: the preview records.
- `libs/contract/`: the API contract.
- `images/machine/`: the machine image for impz.
- `scripts/`: the snapshot writers, and the steps of the image and release jobs.

## Documentation

See the [docs](./docs/README.md).
