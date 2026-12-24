# Repo setup

- **Decision records:** [0001](../../decisions/0001-the-service-only-deploys-previews.md)

A repo gets previews by committing `preview/compose.yaml`. The service runs that file as it stands at
the commit it deploys, so a change to the stack is previewed with the change that needs it.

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
<secret's own>  for each secret the server's config gives this repo, the variables that the
                machine host sets for it
```

## Constraints

- An unknown key under `x-preview`, a `port` outside 1 to 65535, or a `health` that doesn't start
  with `/` fails the deploy before a machine starts, and the failure names the key.
- The source tree arrives with no `.git` folder and no GitHub credential.
- A file that `.gitattributes` marks `export-ignore` is absent, and so are submodules and the
  contents of Git LFS files.
- The stack starts from empty volumes on every deploy, and keeps its volumes through a sleep.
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
- **The contract stays inside the Compose file.** A separate file would need to repeat service names
  and ports.

## Builder decides

- The wording of each failure.
- How the variables reach Compose.

## Out of scope

- App controls, such as a fake clock, a scripted reply or an automatic sign-in. They belong to the
  app, which serves them at its own URL.
- Boot options that a person picks before a preview starts.
