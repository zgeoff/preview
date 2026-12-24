# 0002: Machines sit behind a port

- Date: 2026-12-25
- Decided by: the owner
- Status: decided

## Decision

The service reaches the computers that previews run on through a port of its own. impz is one
adapter of that port. The code that deploys and manages previews never names impz, and the server's
config picks the adapter.

## Why

- The project is open source, and someone who doesn't run impz can still use it.

## Rejected alternatives

| Option | Why not |
| --- | --- |
| call impz's client from the service | everyone who runs the service would have to run impz too |
