# 0001: The service only deploys previews

- Date: 2026-12-25
- Decided by: the owner
- Status: decided

## Decision

The service deploys previews, and shows their logs and runs commands in them. It holds no model
budget, no price and no proxy that counts spend. It can hand a preview a named secret, and whoever
runs the machine host or the upstream decides what that secret may do.

## Why

- Most repos call no model, so a budget in the service is weight that every deployment carries.
- A limit works best in the system that enforces it, such as the gateway that holds the credential.
- App features in the service, such as a fake clock, would tie it to one app.

## Rejected alternatives

| Option | Why not |
| --- | --- |
| a dollar limit per preview, kept by the service | about a quarter of an earlier preview service was this one feature, and it priced one model for one app (2026-12) |
