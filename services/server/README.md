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

The image `ghcr.io/zgeoff/stickybeak` holds the server too. Use it
[with an impz host](../../docs/guides/run-with-impz.md#run-it-as-a-container): it can't make Docker
machines, because it holds no Docker client.

## Features

- **[Previews of pushed commits](../../docs/architecture/overview.md):** a link for each preview,
  which deploys it or wakes it.
- **[Docker machines](../../docs/guides/run-with-docker.md):** each preview on the Docker of one
  computer.
- **[impz machines](../../docs/guides/run-with-impz.md):** each preview at an HTTPS link, and the
  preview sleeps when idle.
- **[GitHub pull requests](../../docs/guides/github-app.md):** a preview for each open pull request
  from the repo itself that has the Compose file.

## Configuration

Put the whole config in one YAML file. Copy one from the setup guide for
[Docker](../../docs/guides/run-with-docker.md#write-the-config) or
[impz](../../docs/guides/run-with-impz.md#write-the-config), and change it with
[Configure the server](../../docs/guides/configure-the-server.md). Find every key in
[the schema](./src/config/parse-server-config.ts).

## Documentation

See the [docs](../../docs/README.md).
