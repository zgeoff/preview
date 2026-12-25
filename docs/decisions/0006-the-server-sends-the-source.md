# 0006: The server sends the source

- Date: 2026-12-25
- Decided by: the designer
- Status: decided

## Decision

The server downloads a commit's files from GitHub and streams them into the machine. The files hold
no `.git` folder, and the machine gets no GitHub credential.

[Access](../architecture/access.md) covers how the server carries this out.

## Why

- A preview's code can read everything in its machine, so a credential there would belong to the code
  that runs.

## Rejected alternatives

| Option | Why not |
| --- | --- |
| clone inside the machine | a GitHub credential would sit beside the pull request's code |
