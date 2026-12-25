**server** is the preview service: the API under `/rpc`, each preview's link, `GET /health` and the
background loops. The [service design](../../docs/design/previews/service.md) gives its rules.

It reads one YAML file, which `--config` names:

```sh
bun services/server/src/main.ts --config stickybeak.yaml
```

This version includes no adapter for a machine host or for GitHub, so it refuses to start and says
why.
