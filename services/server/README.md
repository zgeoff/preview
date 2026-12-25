**server** is the preview service: the API under `/rpc`, each preview's link, `GET /health` and the
background loops.

It reads one YAML file, which `--config` names. Run it from the root of the repo:

```sh
bun services/server/src/main.ts --config stickybeak.yaml
```

The server includes no adapter for a machine host or for GitHub, so it refuses to start and says
why.
