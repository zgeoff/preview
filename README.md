<div align="center">
  <h1>stickybeak</h1>

  <p>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>
</div>

**stickybeak** is a self-hosted service for throwaway previews of pushed commits.

It can't deploy a real preview yet. The preview rules, the API, the links and the `stickybeak`
command are built and tested against in-memory stand-ins. The adapters for a machine host and for
GitHub are not built, so the server refuses to start and says why.

## Quick start

```sh
bun install
bun run test:e2e services/server/e2e/journey-preview.test.ts
```

The end-to-end test starts the server with stand-ins and takes a preview from create to end through
the `stickybeak` command.

## Checks

```sh
bun run audit
bun run deadcode
bun run format:check
bun run lint:full
bun run typecheck
bun run test
bun run test:e2e services/server/e2e/journey-preview.test.ts
bun run check:docs
```

## Layout

- `apps/cli/`: the `stickybeak` command.
- `services/server/`: the preview service.
- `modules/previews/`: the preview rules.
- `adapters/preview-store-sqlite/`: the preview records.
- `libs/contract/`: the API contract.
