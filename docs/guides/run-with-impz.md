# Run stickybeak with impz

Run the server against an [impz](https://github.com/zgeoff/impz) host, and each preview opens at an
HTTPS link, sleeps when idle and wakes on any request. A secret you give a preview never enters its
machine.

## Before you start

- An impz host on version 9 or later, on a tailnet, that
  [serves HTTPS](https://github.com/zgeoff/impz/blob/main/docs/guides/https.md) there. This guide
  calls its API `https://impz.example.com`.
- The `impz` command, signed in to that host as its owner.
- A computer on that tailnet that runs the server, with [Bun](https://bun.sh) at the version in this
  repo's `.bun-version` file. Put each browser that opens a preview on the tailnet too: stickybeak
  doesn't make a preview public, so its link doesn't answer from the internet.
- A GitHub App installed on the repo. Follow [Create the GitHub App](./github-app.md), and note its
  client ID and the path of its private key.

## Install

1. Get the code and its dependencies:

   ```sh
   git clone https://github.com/zgeoff/stickybeak.git
   cd stickybeak
   bun install
   ```

2. Make a folder for the database and the impz token:

   ```sh
   mkdir -p ~/.local/state/stickybeak
   ```

3. Make an API token for stickybeak, and print the SHA-256 of it for the config:

   ```sh
   export STICKYBEAK_TOKEN="$(openssl rand -hex 32)"
   printf %s "$STICKYBEAK_TOKEN" | sha256sum
   ```

   The variable lasts as long as the shell. Store the token where you keep your other secrets.

## Build the machine image

Build the image on the impz host. The image gives each preview's machine Docker and Docker Compose:

```sh
impz images build images/machine --name stickybeak-machine
impz images pin stickybeak-machine
```

Expect `stickybeak-machine` in `impz images list`. The pin keeps the host from evicting the image
while no preview uses it.

## Add the secrets

Skip this section when your previews need no secret. impz holds each value, and adds it to the
requests that a preview sends to the hosts you name. The preview sees a placeholder in the variable
you name. Add each secret, and paste its value at the prompt:

```sh
impz secrets add preview-mail --kind static --hosts api.example.com --env MAIL_API_KEY
```

## Make the impz token

Make a token that manages one project and can grant only the secrets above. Leave `--grantable` out
when you have none:

```sh
(umask 077 && impz tokens create stickybeak --grant 'manage:project=previews' \
  --grantable preview-mail --human > ~/.local/state/stickybeak/impz-token)
```

The project holds every preview's machine, and stickybeak deletes each machine in it that it doesn't
know. Give the project to one server and nothing else.

## Write the config

Save this as `stickybeak.yaml`, outside any repo, and replace each placeholder:

```yaml
apiListen: 127.0.0.1:8417

# this server's address, which starts each preview's linkURL. Use https unless it is loopback
publicURL: http://127.0.0.1:8417

# a full path: the server does not expand ~
databasePath: <home_folder>/.local/state/stickybeak/stickybeak.db

tokens:
  - name: me
    sha256: <token_sha256>

repos:
  - name: <owner>/<repo>
    secrets: [mail] # leave this out when the repo needs none

github:
  appClientID: <client_id>
  appKeyFile: <path_to_pem_file>

machines:
  kind: impz
  url: https://impz.example.com
  tokenFile: <home_folder>/.local/state/stickybeak/impz-token
  project: previews
  image: stickybeak-machine
  memoryMiB: 1024 # the default
  maxMemoryMiB: 2048 # the default
  secrets: # leave this out when you have none
    mail:
      impzSecret: preview-mail
```

In the repo's Compose file, also pass the proxy and its certificate into the container of each
service that uses a secret, as [Repo setup](../design/previews/repo.md) shows.

## Start the server

```sh
bun services/server/src/main.ts --config <path_to_config>
```

Expect: `listening on http://127.0.0.1:8417`. The server stays in this terminal.

## Deploy one preview

1. In the repo that gets previews, commit `preview/compose.yaml` and push it. This one serves a
   container's port 3000:

   ```yaml
   x-preview:
     port: 8080
     health: /

   services:
     web:
       build: { context: .. }
       ports: ['8080:3000']
   ```

2. In a second terminal, in the `stickybeak` folder, set the token and the server's address:

   ```sh
   export STICKYBEAK_URL=http://127.0.0.1:8417
   export STICKYBEAK_TOKEN=<token>
   ```

3. Create the preview, and wait for its deploy:

   ```sh
   bun apps/cli/src/main.ts create <owner>/<repo> --ref main
   bun apps/cli/src/main.ts wait <preview_id>
   ```

   Expect: `"status":"ready"`, and a `url` such as `https://<name>--previews.impz.example.com`.

4. Open the `url` in a browser on the host's tailnet.

impz puts an idle preview's machine to sleep, and wakes it on the next request. A crawler's request
wakes it too.

## When the server refuses to start

| The message says                            | What to do                                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `machines.tokenFile: the server can't read` | Name a file that the server's user can read.                                               |
| `machines.tokenFile: there is no token`     | [Make the impz token](#make-the-impz-token) again.                                         |
| `machines.tokenFile: impz answered 401`     | Remove the token with `impz tokens remove stickybeak`, and make a new one.                 |
| `machines.url: ... has no HTTPS domain`     | [Set up HTTPS](https://github.com/zgeoff/impz/blob/main/docs/guides/https.md) on the host. |
| `machines.url: ... lacks`                   | Upgrade the impz host to version 9 or later.                                               |
| `machines.url: ... can't enforce`           | Fix the host's firewall, until `impz info` reports the egress policies enforced.           |
| `machines.url: the server can't use`        | Check the URL, and that this computer reaches the host's API.                              |
| `names the secret ... does not define`      | Define the secret under `machines.secrets`, or drop it from the repo.                      |

## When a deploy fails

A preview's `failure.message` holds what impz refused:

- **`FORBIDDEN: ... may not grant or revoke secret`:** the token can't grant a secret that the
  config names, or someone rebound the secret since you made the token. As the host's owner, run
  `impz tokens update stickybeak --grantable preview-mail`. Name every secret in the list, because
  impz removes the grants of one you leave out.
- **`NOT_FOUND: image ... not found`:** [build the image](#build-the-machine-image), or fix
  `machines.image`.
- **`The machine host had no room for 15 minutes`:** end a preview, or give impz a larger RAM
  budget.
- **`The machine host has no disk left`:** end a preview, or free disk on the host.

Then open the preview's `linkURL` and retry.
