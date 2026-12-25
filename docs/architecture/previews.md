# Previews

A preview is one commit of one repo, with a link that never changes. Its record says which commit it
should run, and its machine holds what it does run. The two can differ, so the server works out a
preview's status each time from the record and the machine, and stores no status.

A preview comes from one of two sources. A caller makes one from a branch or a tag, and it has an
expiry. An open pull request gets one by itself, with no expiry, and it goes when the pull request
closes.

[Deploys and wakes](./deploys-and-wakes.md) owns how the machine comes to run the commit.
[Pull requests](./pull-requests.md) owns when a pull request gets a preview.

## Status

```mermaid
flowchart LR
  pull[pull request] --> waiting
  create["a caller's create"] --> queued
  waiting -->|"opened"| queued
  queued -->|"has a machine"| building
  building --> ready
  building --> failed
  failed -->|"opened by hand"| queued
  ready <-->|"idle, opened"| asleep
  ready -->|"push"| waiting
```

The record separates the commit that the preview should run from the commit that its stack runs now.
A push that keeps the Compose file changes only the first, so the preview is `waiting` while the old
stack keeps running, and the next open deploys the new commit. A push starts no deploy, because most
previews are never opened: people opened 2 in a sample of 31 pull requests (2026-12).

A failure belongs to the commit it happened on. When the preview moves to another commit, the
failure no longer counts, and the preview is `waiting` again. A browser that opens the link of a
failed preview gets the reason and a retry button, so a page that reloads itself doesn't repeat a
broken deploy.

The machine host alone knows whether a machine is awake. It can put a machine to sleep or wake it
without the server, so `ready` and `asleep` come from the host at the moment someone asks. A status
saved in the record would be wrong after the host's first such change.

## Use

A preview that nobody has used for the configured time goes to sleep. An open, a command, a log read
and the end of a deploy each count as use. So does a request to the app, where the machine host
reports one. Docker reports none, so there a preview can fall asleep under someone who is reading a
page. Their next open wakes it with its data.

A command or a service log that someone is still reading holds the preview awake until it ends,
however long ago it began. The machine host can still put the machine to sleep by itself.

## The end of a preview

A preview ends when a caller ends it, its expiry passes, its pull request closes, a push removes the
Compose file, or the server starts with a config that no longer allows its repo.

The server records the end before it touches the machine, and the store refuses an ordinary change
to an ended record. A deploy that finishes late therefore can't bring a preview back, and an ended
preview never reopens.

The machine's deletion can fail, or the server can stop first. The server regularly deletes each
machine that no live preview owns, and does so when it starts. A preview's record exists before its
machine does, and the sweep lists the machines before the records, so it never takes a new preview's
machine for an orphan. A lost database makes every machine an orphan, and the next sweep deletes
them all.

An ended record stays for a while, so a caller can still read why the last build failed. The record
of a pull request that is still open stays longer, because it is what stops a preview that a caller
ended from coming back for the same commit.
