# 0004: A commit is deployed through a ref

- Date: 2026-12-25
- Decided by: the designer
- Status: decided

## Decision

A caller names a branch or a tag to deploy. A caller can add a commit's SHA, and the server deploys
it only when it is in the history of that branch or tag. The server refuses a SHA on its own.

[Access](../architecture/access.md) covers how the server carries this out.

## Why

- GitHub serves a fork's commits through the parent repo by their SHA (checked 2026-12). A SHA alone
  can therefore name code that nobody with access to the repo wrote, and it would run with the
  repo's secrets.

## Rejected alternatives

| Option | Why not |
| --- | --- |
| take any SHA that GitHub serves for the repo | a fork's code would run with the repo's secrets |
