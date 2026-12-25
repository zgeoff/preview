**server** is the preview service: the API under `/rpc`, each preview's link, `GET /health`,
GitHub's webhook and the background loops.

It reads one YAML file, which `--config` names. Run it from the root of the repo:

```sh
bun services/server/src/main.ts --config stickybeak.yaml
```

The server includes no adapter for a machine host, so it refuses to start and says why.

It reads pull requests from GitHub as your own GitHub App, which
[Create the GitHub App](../../docs/guides/github-app.md) sets up.
