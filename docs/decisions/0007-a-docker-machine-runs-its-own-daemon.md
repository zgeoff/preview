# 0007: A Docker machine runs its own daemon

- Date: 2026-12-25
- Decided by: the designer
- Status: decided

## Decision

On Docker, each preview gets a privileged container that runs a Docker daemon of its own. The server
refuses to use Docker until the operator's config accepts that a preview's code can take over the
computer.

[Machines](../architecture/machines.md) covers how the server carries this out.

## Why

- Two previews can ask for the same container name or port, and a daemon each keeps them apart.
- The same Compose commands then work on Docker and on impz.

## Rejected alternatives

| Option | Why not |
| --- | --- |
| run every stack on the operator's own daemon | needs no privileged container, but two previews that ask for the same container name or port clash |
