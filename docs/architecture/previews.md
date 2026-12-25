# Previews

A preview is one commit of one repo, with an ID that never changes and a link made from it. Its
record says which commit it should run, and its machine holds what it does run. The two can differ,
so the server works out a preview's status each time from the record and the machine, and stores no
status.

A preview comes from one of two sources. A caller makes one from a branch or a tag. It has an
expiry, and it stays on its commit when the branch moves, until a caller redeploys it with a ref. An
open pull request gets one by itself, with no expiry, and it goes when the pull request closes.

[Deploys and wakes](./deploys-and-wakes.md) owns how the machine comes to run the commit.
[Pull requests](./pull-requests.md) owns when a pull request gets a preview.

## Status

An ended preview is `ended` whatever else is true of it. A deploy in progress counts next, then a
failure of the commit the preview should run, then a preview that has never deployed, runs another
commit or has lost its machine. The machine host decides the rest, except that a preview the server
is still waking is `asleep`.

The record separates the commit that the preview should run from the commit that its stack runs now.
A push that keeps the Compose file changes only the first, so a ready preview becomes `waiting`
while the old stack keeps running, and the next open deploys the new commit. A push starts no
deploy, because most previews are never opened: people opened 2 in a sample of 31 pull requests
(2026-12).

A failure belongs to the commit it happened on. When the preview moves to another commit, the
failure no longer counts, and the preview is `waiting` again. A browser that opens the link of a
failed preview gets the reason and a retry button, so the waiting page, which reloads itself, never
repeats a broken deploy.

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

A preview ends when a caller ends it, its expiry passes, its pull request closes, a push to its pull
request removes the Compose file, or the server starts with a config that no longer allows its repo.

The server records the end before it touches the machine, and the store refuses an ordinary change
to an ended record. A deploy that finishes late therefore can't bring a preview back, and an ended
preview never reopens.

The machine's deletion can fail, or the server can stop first. The server regularly deletes each
machine that no live preview owns, and does so when it starts. A preview's record exists before its
machine does, and the sweep lists the machines before the records, so it never takes a new preview's
machine for an orphan. A lost database makes every machine an orphan, and the next sweep deletes
them all.

An ended record stays for a while, so a caller can still read the last build's log, though the
server no longer says why a deploy failed. The record of a pull request that is still open stays
longer. When a caller ended that preview, the record is what stops it from coming back for the same
commit.
