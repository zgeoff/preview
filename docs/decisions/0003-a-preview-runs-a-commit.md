# 0003: A preview runs a commit

- Date: 2026-12-25
- Decided by: the owner
- Status: decided

## Decision

A preview runs any commit that a branch or a tag of an allowed repo holds. A pull request is one
source of previews, and a caller can ask for one with no pull request. Such a preview has an expiry:
a default, which the caller can override up to a cap.

## Why

- The owner wants to preview a commit without opening a pull request for it.
- No event marks the end of a preview that has no pull request, so it needs an expiry.

## Rejected alternatives

| Option | Why not |
| --- | --- |
| one preview per pull request, and no other kind | a commit with no pull request couldn't be previewed |
