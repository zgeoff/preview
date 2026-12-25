# Run stickybeak with Docker

Run the server on a Linux computer with Docker, and each preview opens in a browser on that
computer.

**A preview's code can take over the computer.** Each preview runs in a privileged container, which
is no security boundary. Use a computer or a virtual machine that holds nothing else, unless you
would run the repo's code on this computer anyway.

## Before you start

- A Linux computer with Docker Engine 28.0.0 or later, where your user can run `docker ps`. Older
  releases let other computers on the same network segment reach a preview's port.
- A Linux kernel 5.14 or later with cgroup v2, which stopping a command needs.
- [Bun](https://bun.sh) 1.5.0 or later.
- A GitHub App installed on the repo. Follow [Create the GitHub App](./github-app.md), and note its
  client ID and the path of its private key.

## Install

1. Install the server and the CLI:

   ```sh
   bun add --global @stickybeak/server @stickybeak/cli
   ```

   Expect `stickybeak --version` to print a version. If your shell can't find the command, add the
   folder that `bun pm bin --global` prints to your `PATH`.

2. Make a folder for the database:

   ```sh
   mkdir -p ~/.local/state/stickybeak
   ```

3. Make an API token, and print the SHA-256 of it for the config:

   ```sh
   export STICKYBEAK_TOKEN="$(openssl rand -hex 32)"
   printf %s "$STICKYBEAK_TOKEN" | sha256sum
   ```

   The variable lasts as long as the shell. Store the token where you keep your other secrets.

## Write the config

Save this as `stickybeak.yaml`, outside any repo, and replace each placeholder:

```yaml
# both must be loopback with Docker machines
apiListen: 127.0.0.1:8417
publicURL: http://127.0.0.1:8417

# a full path: the server does not expand ~
databasePath: <home_folder>/.local/state/stickybeak/stickybeak.db

tokens:
  - name: me
    sha256: <token_sha256>

repos:
  - name: <owner>/<repo>

github:
  appClientID: <client_id>
  appKeyFile: <path_to_pem_file>

machines:
  kind: docker

  # marks this server's containers and volumes: give each server on one computer its own
  deployment: home

  allowPrivileged: true

  # how many previews run at once
  maxAwake: 2
```

To give a repo's previews a secret, write its value to a file that only your user can read. The
preview's code can read the value too. Then add the 2 `secrets` keys below to the sections you have:

```yaml
repos:
  - name: <owner>/<repo>
    secrets: [mail]

machines:
  # keep the other keys of this section
  secrets:
    mail:
      variable: MAIL_API_KEY
      valueFile: <path_to_value_file>
```

## Start the server

```sh
stickybeak-server --config <path_to_config>
```

Expect: `listening on http://127.0.0.1:8417`. The server stays in this terminal. Its first preview
downloads the machine image, so that one takes longer.

## Make the first preview

1. In the repo that gets previews, commit `preview/compose.yaml` and push it. This one builds the
   Dockerfile at the root of the repo and serves the app on its port 3000, which must answer at `/`:

   ```yaml
   x-preview:
     port: 8080
     health: /

   services:
     web:
       build: { context: .. }
       ports: ['8080:3000']
   ```

   For another app, or for a health path, the app's own URL or a secret, see
   [Set up a repo for previews](./set-up-a-repo.md).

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

   Expect: `"status":"ready"`, and a `url` such as `http://<name>.localhost:<port>`.

4. Open the `url` in a browser on the same computer. Expect: your app.

## Use the preview

```sh
stickybeak logs <preview_id>                  # the build log
stickybeak logs <preview_id> --service web    # one service's log
stickybeak run <preview_id> web -- ls         # a command in a service
stickybeak end <preview_id>                   # deletes the machine and its disk
```

Unless you change the time, a preview goes to sleep soon after 30 minutes without use, and keeps its
data. When `maxAwake` previews are awake and another starts, the server can put one to sleep after 5
minutes without use. The server can't see the requests that reach the app, so a preview can fall
asleep while you use it. Open its `linkURL` to wake it. To change that time, or to allow more repos,
see [Configure the server](./configure-the-server.md).
