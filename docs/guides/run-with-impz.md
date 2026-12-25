# Run stickybeak with impz

Run the server against an [impz](https://github.com/zgeoff/impz) host, and each preview's app opens
at an HTTPS address, sleeps when idle and wakes on any request. A secret you give a preview never
enters its machine.

## Before you start

- An impz host on version 9 or later, on a tailnet, that
  [serves HTTPS](https://github.com/zgeoff/impz/blob/main/docs/guides/https.md) there. This guide's
  `impz` commands match version 9.0.0-rc.12. The server refuses a host that can't enforce an egress
  policy, which `impz info` reports, or that lacks a feature it needs, as
  [When the server refuses to start](#when-the-server-refuses-to-start) shows. This guide calls its
  API `https://impz.example.com`.
- The `impz` command, signed in to that host as its owner.
- A computer on that tailnet that runs the server, with [Bun](https://bun.sh) 1.5.0 or later. Put
  each browser that opens a preview on the tailnet too: stickybeak doesn't make a preview public, so
  its link doesn't answer from the internet.
- A GitHub App installed on the repo. Follow [Create the GitHub App](./github-app.md), and note its
  client ID and the path of its private key.

## Install

1. Install the server and the CLI:

   ```sh
   bun add --global @stickybeak/server @stickybeak/cli
   ```

   Expect `stickybeak --version` to print a version. If your shell can't find the command, add the
   folder that `bun pm bin --global` prints to your `PATH`.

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

## Add the machine image

Add the released image to the impz host. It gives each preview's machine Docker and Docker Compose.
For `<version>`, use the version that `stickybeak --version` prints:

```sh
impz images add ghcr.io/zgeoff/stickybeak-machine:<version> --name stickybeak-machine
impz images pin stickybeak-machine
```

Expect `impz images list` to show `stickybeak-machine` as pinned. The pin keeps the host from
evicting the image while no preview uses it.

The released image is amd64 only. For an arm64 host, or to change what a machine holds, build the
image in place of the first command:

```sh
git clone https://github.com/zgeoff/stickybeak.git
impz images build stickybeak/images/machine --name stickybeak-machine
```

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

The `linkURL` above opens only on the server's own computer. Before you share a pull request's link,
serve port 8417 at an HTTPS address on the tailnet, such as with `tailscale serve --bg 8417`, and
set `publicURL` to that address.

When a service uses a secret, pass the proxy and its certificate into its container, as
[Set up a repo for previews](./set-up-a-repo.md#use-a-secret) shows. For more repos, or another idle
time or expiry, see [Configure the server](./configure-the-server.md).

## Start the server

Start it from npm here, or from its image as [Run it as a container](#run-it-as-a-container) shows.

```sh
stickybeak-server --config <path_to_config>
```

Expect: `listening on http://127.0.0.1:8417`. The server stays in this terminal.

### Run it as a container

The released image is amd64 only. Put the config and each file it names in one folder, `config`,
that user 1000 can read. In the config, change these keys:

```yaml
apiListen: 0.0.0.0:8417
databasePath: /data/stickybeak.db
github:
  appClientID: <client_id>
  appKeyFile: /etc/stickybeak/<pem_file>
machines:
  tokenFile: /etc/stickybeak/impz-token # keep the other keys of this section
```

Then start the container. For `<version>`, use the version that `stickybeak --version` prints:

```sh
docker run --detach --publish 127.0.0.1:8417:8417 --volume stickybeak-data:/data \
  --volume "$PWD/config:/etc/stickybeak:ro" ghcr.io/zgeoff/stickybeak:<version> \
  --config /etc/stickybeak/stickybeak.yaml
```

Expect `curl http://127.0.0.1:8417/health` to print `ok`. It prints an error while the impz host
doesn't answer.

## Deploy one preview

1. In the repo that gets previews, commit `preview/compose.yaml` and push it. This one builds the
   Dockerfile at the root of the repo and serves the app on its port 3000, which must answer at `/`.
   For another app, see [Set up a repo for previews](./set-up-a-repo.md):

   ```yaml
   x-preview:
     port: 8080
     health: /

   services:
     web:
       build: { context: .. }
       ports: ['8080:3000']
   ```

2. In a second terminal, set the token and the server's address:

   ```sh
   export STICKYBEAK_URL=http://127.0.0.1:8417
   export STICKYBEAK_TOKEN=<token>
   ```

3. Create the preview, and wait for its deploy:

   ```sh
   stickybeak create <owner>/<repo> --ref main
   stickybeak wait <preview_id>
   ```

   Expect: `"status":"ready"`, and a `url` such as `https://<name>--previews.impz.example.com`.

4. Open the `url` in a browser on the host's tailnet. Expect: your app.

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
- **`NOT_FOUND: image ... not found`:** [add the image](#add-the-machine-image), or fix
  `machines.image`.
- **`The machine host had no room for 15 minutes`:** end a preview, or give impz a larger RAM
  budget.
- **`The machine host has no disk left`:** end a preview, or free disk on the host.

Then open the preview's `linkURL` and retry.
