# Docs

How it works:

- [Overview](./architecture/overview.md) covers the path from a link to a running commit, and the
  parts.
- [Previews](./architecture/previews.md) covers a preview's status, its use and its end.
- [Deploys and wakes](./architecture/deploys-and-wakes.md) covers how a commit gets into a machine.
- [Machines](./architecture/machines.md) covers what the server relies on from Docker and impz.
- [Pull requests](./architecture/pull-requests.md) covers how previews follow GitHub.
- [Access](./architecture/access.md) covers who can call the server and what a preview can reach.

Decisions:

- [0001: The service only deploys previews](./decisions/0001-the-service-only-deploys-previews.md)
- [0002: Machines sit behind a port](./decisions/0002-machines-sit-behind-a-port.md)
- [0003: A preview runs a commit](./decisions/0003-a-preview-runs-a-commit.md)
- [0004: A commit is deployed through a ref](./decisions/0004-a-commit-is-deployed-through-a-ref.md)
- [0005: Only the config gives a repo a secret](./decisions/0005-only-the-config-gives-a-repo-a-secret.md)
- [0006: The server sends the source](./decisions/0006-the-server-sends-the-source.md)
- [0007: A Docker machine runs its own daemon](./decisions/0007-a-docker-machine-runs-its-own-daemon.md)

Guides:

- Follow [Run stickybeak with Docker](./guides/run-with-docker.md) to your first preview.
- Follow [Run stickybeak with impz](./guides/run-with-impz.md) to deploy previews on an impz host.
- Follow [Create the GitHub App](./guides/github-app.md) to give the server access to GitHub.
- Follow [Set up a repo for previews](./guides/set-up-a-repo.md) to add the Compose file that a repo
  needs.
- Read [Configure the server](./guides/configure-the-server.md) to change repos, lifetimes and
  tokens.

Runbook:

- [Release stickybeak](./runbooks/release.md) covers turning releases on and a release that stops
  halfway.
