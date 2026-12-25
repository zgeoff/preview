<div align="center">
  <h1>@stickybeak/server</h1>

  <p>
    <a href="https://www.npmjs.com/package/@stickybeak/server"><img src="https://img.shields.io/npm/v/@stickybeak/server" alt="npm version"></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>

  <p>
    <a href="../../docs/README.md">Documentation</a> •
    <a href="../../docs/guides/run-with-docker.md">Run stickybeak with Docker</a> •
    <a href="../../docs/guides/run-with-impz.md">Run stickybeak with impz</a>
  </p>
</div>

**@stickybeak/server** runs a throwaway preview of each pushed commit you ask for.

## Install

You need [Bun](https://bun.sh) 1.5.0 or later, and a GitHub App that
[reads your repos](../../docs/guides/github-app.md).

```sh
bun add --global @stickybeak/server
```

## Usage

Start the server with its YAML config file:

```sh
stickybeak-server --config stickybeak.yaml
```

To run it as a container, use the image, and give it an [impz](https://github.com/zgeoff/impz) host
in the config. The image can't make Docker machines, because a container has no Docker. Set
`apiListen` to `0.0.0.0:8417` and `databasePath` to a file in `/data`, and let user 1000 read the
config and the files it names:

```sh
docker run --detach --publish 127.0.0.1:8417:8417 --volume stickybeak-data:/data \
  --volume "$PWD/config:/etc/stickybeak:ro" ghcr.io/zgeoff/stickybeak:<version> \
  --config /etc/stickybeak/stickybeak.yaml
```

The image is amd64 only. On another architecture, run the server from npm.

## Features

- **[Previews of pushed commits](../../docs/design/previews/service.md):** the API under `/rpc`,
  each preview's link, `GET /health` and the background loops.
- **[Docker machines](../../docs/guides/run-with-docker.md):** each preview on the Docker of one
  computer.
- **[impz machines](../../docs/guides/run-with-impz.md):** each preview at an HTTPS link, and the
  preview sleeps when idle.
- **[GitHub pull requests](../../docs/guides/github-app.md):** a preview for each pull request,
  through your own GitHub App.

## Configuration

Put the whole config in one YAML file, and name it with `--config`. Copy one from the setup guide
for [Docker](../../docs/guides/run-with-docker.md#write-the-config) or
[impz](../../docs/guides/run-with-impz.md#write-the-config).

## Documentation

See the [docs](../../docs/README.md).
