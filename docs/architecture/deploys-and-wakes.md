# Deploys and wakes

A deploy puts a commit into a preview's machine with empty volumes, and a wake starts the stack that
is there and keeps its volumes. The server runs one deploy, wake or sleep of a preview at a time,
and each preview's work runs apart from the others', though all of it shares the machine host's room
and its image download. A deploy can be cut off at any point, so each of its steps can run again
from the start.

A stack is the containers, networks and volumes that Compose makes from the repo's file.

[Previews](./previews.md) owns the status that this work changes, and [Machines](./machines.md) owns
what the server asks of a machine host.

## One operation per preview

Two people can open one link at the same moment, while a timer decides to put that preview to sleep.
The server takes decisions about one preview in turn, so no two of them act on the same state. A
deploy or a wake runs outside the turn that starts it, so a later caller can see it and join it. An
open during either one starts nothing new. A redeploy, a command or a service log during a deploy is
refused as `busy` instead, because the stack it asks for is being replaced.

The store holds the queue: a record's pending work is what makes it `queued` or `building`. The
deploy itself runs in memory, so code that writes pending work must also start the deploy, or the
preview stays queued until the server restarts.

## A deploy's steps

```mermaid
flowchart LR
  read[read the Compose file] --> machine[ensure the machine]
  machine --> down[take the old stack down]
  down --> source[replace the source folder]
  source --> up[build and start the stack]
  up --> health[check the app's health]
```

- The server checks `x-preview` and finds the service names before anything is made, so a mistake
  there costs no machine. Compose checks the rest of the file in the machine.
- The old stack goes down with the source folder it came from still in place, because Compose needs
  the old file to know what to remove. The record forgets the old stack before that folder is
  replaced, so a repeated deploy doesn't look for it.
- The new source is unpacked beside the old folder and swapped in whole, so no build sees half a
  commit.
- The old stack is gone before the new one builds. A commit that doesn't build therefore leaves the
  preview with nothing running, and a deploy of the earlier commit brings it back.
- A deploy keeps the commit it started with. When a push moves the preview meanwhile, the deploy
  finishes, and the preview is `waiting` for the newer commit. When the preview ends meanwhile, the
  server stops the deploy.
- The health check follows no redirect, and it sets the path on the machine's own URL, so no Compose
  file can send it to another host.

## Interruptions

The server saves each step before the step runs. The deploy runs once more from its first step when
the server stops, a command's connection drops, or a call to GitHub or the machine host throws. A
second interruption fails it, so a commit that brings the server down can't do so forever.

A result that the server did get, such as a missing file, a build's error or a passed time limit,
fails the deploy at once.

## A full machine host

Only the machine host decides whether there is room for a machine, because a count kept beside it
would drift from it. On Docker that is the adapter's own limit, and on impz it is the host's. The
host answers that it has no room, and says whether memory or disk ran out:

- **When memory runs out,** the server puts the least recently used idle preview to sleep and asks
  again. An idle preview here is one that nobody used for a few minutes, which is shorter than the
  operator's idle time. One with a deploy, a command or a log read in progress is never idle. When
  no preview is idle, a deploy stays queued until its time in the queue runs out. A wake answers
  `machine-no-room` at once, because someone is waiting for it.
- **When disk runs out,** the deploy fails at once. A sleeping machine keeps its disk, so sleep
  frees none.

## Wakes

A machine that is awake can still have a stack that is down, such as after its host restarted. An
open therefore checks the app's health before it calls the preview ready, and wakes a preview whose
app doesn't answer.

A failed wake keeps the volumes, and the next open tries the wake again, so a slow start loses no
data. A redeploy is how a caller starts afresh. After a deploy that built its stack and then failed
its health check, a caller can still run commands and read the logs, because that is when they need
to.
