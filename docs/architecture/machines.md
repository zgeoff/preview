# Machines

A machine is an isolated Linux computer that holds one preview's Compose stack. The server reaches
machines through one port, and an adapter behind it speaks to Docker or to impz. The port hands out
a machine that can run commands, and knows nothing of Compose, so how a stack is built and read is
written once for every host. [0002](../decisions/0002-machines-sit-behind-a-port.md) records why
there is a port.

An adapter is the code for one kind of machine host. The config picks one, and a deployment uses
that one for every preview.

[Deploys and wakes](./deploys-and-wakes.md) owns when the server asks for a machine, and
[Access](./access.md) owns what the code inside one can reach.

## Promises of every host

- **An awake machine is ready for a deploy.** Its Docker daemon answers, and Compose and `tar` are
  there.
- **To ensure a machine is safe to repeat.** The call makes, wakes or changes the machine until it
  fits, and two calls make one machine. An adapter answers `unknown` when its request may have gone
  out and no answer came, and the server asks again.
- **A machine keeps its URL and its disk for life,** even when its port or its secrets change. A
  preview's app is told its own URL when it starts, and the next deploy needs the source folder on
  that disk to take the old stack down.
- **The URL is a secure context in a browser,** so an app's `Secure` cookies and passkeys work.
- **A command that its caller drops never meets the next one,** so a repeated deploy never runs
  beside the build of the one before. Each command runs in a cgroup of its own, because a process
  can leave its parent and its session but not its cgroup. When the stop fails, Docker gets a new
  container before the next command, and impz gets no new command until the stop works.
- **Each call answers or throws within a time limit,** so a silent host holds up no other work on
  that preview for longer than that. A command can run past the limit once it has started.

The same contract tests run against each adapter and against the in-memory fake that the other tests
use, so a rule that the fake keeps is one the real hosts keep too.

A command in a service runs through Compose inside the machine. Stopping it stops the Compose
command, and the process that Compose started in the service's container can live on until the stack
is replaced.

## Ownership of machines

The server deletes each machine that the host lists and no preview owns. The list must therefore
hold only this deployment's machines. On Docker each container and volume carries the config's
`deployment` label, and on impz each machine sits in the config's `project`. Neither key has a
default, because two servers that shared one would delete each other's previews.

## Docker

A machine is a privileged container that runs a Docker daemon of its own. The daemon keeps previews
apart from each other, and the container is no security boundary: a preview's code can take over the
computer. [0007](../decisions/0007-a-docker-machine-runs-its-own-daemon.md) records why.

A machine's data volume holds the images, the stack's volumes and the label with the host port, so
the adapter can replace the container and keep the preview. Removal takes the data volume last,
because the volume is what lists the machine while any part of it is left. A second volume holds the
folder above the source folder. A deploy replaces the source folder whole, and a mount point can't
be replaced.

Ports are published on loopback alone, and the server refuses a config whose own addresses aren't
loopback, because a preview's URL opens only on the computer that runs it.

Docker has no memory budget to ask, so the config sets how many machines may be awake.

## impz

A machine is an imp, which is a small virtual machine. impz puts an imp to sleep by itself once
nothing has used it for a short time, a minute by default. The server therefore keeps renewing a
hold on each awake machine whose preview someone used within the config's idle time. While a hold
lasts, impz neither times the imp out nor sleeps it to win back memory, but the server can still put
it to sleep to make room. impz wakes a machine on any request to its URL, so a preview can wake
without the server. Machines stay out of impz's backups, because a preview can be deployed again.

The adapter reads impz's refusals for want of memory or disk as no room. The server checks at start
that the host serves HTTPS, can enforce an egress policy and has each feature the adapter relies on,
because an older host ignores a field that it doesn't know, and a machine would then run without the
protection the field asks for.
