**server** is the preview service: the API under `/rpc`, each preview's link, `GET /health`,
GitHub's webhook and the background loops.

It reads one YAML file, which `--config` names. Run it from the root of the repo:

```sh
bun services/server/src/main.ts --config stickybeak.yaml
```

It makes each preview's machine on Docker, as
[Run stickybeak with Docker](../../docs/guides/run-with-docker.md) sets up, or on an impz host, as
[Run stickybeak with impz](../../docs/guides/run-with-impz.md) sets up.

It reads pull requests from GitHub as your own GitHub App, which
[Create the GitHub App](../../docs/guides/github-app.md) sets up.
