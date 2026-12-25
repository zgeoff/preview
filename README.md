<div align="center">
  <h1>stickybeak</h1>

  <p>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>
</div>

**stickybeak** is the start of a self-hosted service for throwaway previews of pushed commits.

The service is not built yet. This repo holds its workspace, its checks and an empty server.

## Quick start

```sh
bun install
bun services/server/src/main.ts
```

## Checks

```sh
bun run audit
bun run deadcode
bun run format:check
bun run lint:full
bun run typecheck
bun run test
bun run check:docs
```

## Layout

- `services/`: the deployed programs. `services/server/` is the preview service.
