# Repo setup

- **Decision records:** [0001](../../decisions/0001-the-service-only-deploys-previews.md)

A repo gets previews by committing `preview/compose.yaml`, once the server's config allows the repo
and the service's GitHub App is installed on it. An operator can do both for every repo of an owner
at once. The service runs that file as it stands at the commit it deploys, so a change to the stack
is previewed with the change that needs it.

## Shape

```mermaid
flowchart LR
  commit[commit] --> file[preview/compose.yaml]
  file -->|"x-preview"| service[preview service]
  service -->|"PREVIEW_URL, PREVIEW_COMMIT"| stack[Compose stack]
  config[server config] -->|"secrets by name"| stack
```

## Contracts

```yaml
# preview/compose.yaml, in the repo that wants previews
x-preview:
  port: 8080 # the machine port the preview's URL reaches. Default: 8080
  health: /health/ready # a GET here answers 2xx or 3xx once the app works. Default: /

services:
  web:
    build: { context: .. }
    ports: ['8080:3000']
    environment:
      PUBLIC_URL: ${PREVIEW_URL}
      MAIL_API_KEY: ${MAIL_API_KEY:-}
```

The service sets these variables on every Compose command, so the file can read them:

```text
PREVIEW_URL     the origin a browser opens, with no trailing slash. It stays the same for the
                preview's life
PREVIEW_COMMIT  the full SHA of the commit that runs
MAIL_API_KEY    an example of a secret's variable. The operator names it. Its value is the secret
                on Docker, and a placeholder on impz
HTTPS_PROXY, NO_PROXY, SSL_CERT_FILE, NODE_EXTRA_CA_CERTS, NODE_USE_ENV_PROXY
                set only where the machine host adds a secret to requests on their way out, as impz
                does. Both certificate variables hold a path in the machine
```

A container that uses a secret must work both ways, so it takes the proxy and its certificate too:

```yaml
services:
  web:
    environment:
      MAIL_API_KEY: ${MAIL_API_KEY:-}
      HTTPS_PROXY: ${HTTPS_PROXY:-}
      NO_PROXY: ${NO_PROXY:-}
      SSL_CERT_FILE: ${SSL_CERT_FILE:+/etc/preview/ca.pem}
      NODE_EXTRA_CA_CERTS: ${SSL_CERT_FILE:+/etc/preview/ca.pem} # these 2 are for Node
      NODE_USE_ENV_PROXY: ${NODE_USE_ENV_PROXY:-}
    volumes:
      - ${SSL_CERT_FILE:-/dev/null}:/etc/preview/ca.pem:ro
```

## Constraints

- An unknown key under `x-preview`, a `port` outside 1 to 65535, or a `health` that doesn't start
  with `/` fails the deploy before a machine starts, and the failure names the key.
- The source tree arrives with no `.git` folder and no GitHub credential.
- A file that `.gitattributes` marks `export-ignore` is absent, and so are submodules and the
  contents of Git LFS files.
- Every deploy starts with the stack's own volumes empty and a fresh source folder. A volume marked
  `external` is the repo's to reset. A sleep keeps both.
- A repo can't name a secret it wants. Only the server's config gives a secret to a repo, so no
  commit can widen what the repo's previews reach.
- An app that listens only on the machine's loopback fails its health check, and the failure says to
  listen on `0.0.0.0`.

## Designer's calls and assumptions

- **Secrets are given in the server's config alone.** The other design read a list from the repo's
  default branch. It would add a second file to trust and a rule about which branch counts.
- **The service streams the source into the machine.** The other design cloned inside the machine,
  which puts a GitHub credential where the pull request's code runs. An app that reads its commit
  from `.git` reads `PREVIEW_COMMIT` instead.
- **A stack that uses a secret passes the proxy settings on itself.** The service could rewrite each
  repo's Compose file to add them. The file that runs would then differ from the file in the repo.
- **The contract stays inside the Compose file.** A separate file would need to repeat service names
  and ports.

## Builder decides

- The wording of each failure.
- How the variables reach Compose.

## Out of scope

- App controls, such as a fake clock, a scripted reply or an automatic sign-in. They belong to the
  app, which serves them at its own URL.
- Boot options that a person picks before a preview starts.
