<div align="center">
  <h1>@stickybeak/cli</h1>

  <p>
    <a href="https://www.npmjs.com/package/@stickybeak/cli"><img src="https://img.shields.io/npm/v/@stickybeak/cli" alt="npm version"></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>

  <p>
    <a href="../../docs/README.md">Documentation</a> •
    <a href="../../docs/guides/run-with-docker.md">Run stickybeak with Docker</a>
  </p>
</div>

**@stickybeak/cli** creates and drives the previews of a stickybeak server from a shell or an agent.

## Install

You need [Bun](https://bun.sh) 1.5.0 or later, and a running
[stickybeak server](../../services/server/README.md).

```sh
bun add --global @stickybeak/cli
```

## Usage

Name the server and your API token:

```sh
export STICKYBEAK_URL=http://127.0.0.1:8417
export STICKYBEAK_TOKEN=<token>
```

Create a preview of a branch, and wait for its deploy:

```sh
stickybeak create <owner>/<repo> --ref main
stickybeak wait <preview_id>
```

## Features

- **[Previews](../../docs/architecture/previews.md):** create, open, redeploy, extend and end a
  preview, and read its logs or run a command in it.
- **Output for agents:** each command prints JSON, or readable text when you ask for it.

## Configuration

Set `STICKYBEAK_URL` to the server's URL. Put your token in `STICKYBEAK_TOKEN`, or set
`STICKYBEAK_TOKEN_FILE` to a file that holds it.

## Documentation

See the [docs](../../docs/README.md).
