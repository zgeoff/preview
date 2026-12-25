# 0005: Only the config gives a repo a secret

- Date: 2026-12-25
- Decided by: the designer
- Status: decided

## Decision

The server's config lists the secrets that each repo's previews get. Nothing in a repo can name a
secret that it wants.

[Access](../architecture/access.md) covers how the server carries this out.

## Why

- The operator owns the secrets. With one list, in a file that only the operator changes, a commit
  can't give its own preview another secret.

## Rejected alternatives

| Option | Why not |
| --- | --- |
| read a list from the repo's default branch | a second file to trust, and a rule about which branch counts |
