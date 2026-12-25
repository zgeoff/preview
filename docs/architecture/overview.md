# Overview

A person or an agent asks for a pushed commit of a repo, and gets back a link to that commit
running. One server process holds the rules. It starts the repo's Compose stack in a machine of its
own, puts the machine to sleep when nobody uses it, and deletes it when the preview ends. Everything
the server makes is disposable, so a lost preview costs its data and one more deploy.

A machine is an isolated Linux computer with its own Docker daemon. A machine host makes machines:
Docker on the server's own computer, or an [impz](https://github.com/zgeoff/impz) host.

## From a link to a running commit

```mermaid
flowchart LR
  browser -->|"opens the link"| server
  cli[CLI] -->|"API call"| server
  server -->|"Compose file, commit's files"| github[GitHub]
  server -->|"makes, wakes, runs commands"| host[machine host]
  host --> machine[machine with the Compose stack]
  server -->|"health check"| machine
  browser -->|"redirected to the app"| machine
```

A caller of the API and a browser at a preview's link reach the same rules, so a preview behaves the
same whoever opens it. The server reads the Compose file, asks for a machine, sends the commit's
files into it and starts the stack there. The browser then talks to the app at the machine's own
URL, and the server is out of the path. The server therefore learns of the app's traffic only where
the machine host reports it.

- [Previews](./previews.md) covers the record that each preview has, the status a caller sees, and
  what ends a preview.
- [Deploys and wakes](./deploys-and-wakes.md) covers how a commit gets into a machine, and what
  survives a crash, a second caller and a full host.

## Where each part runs

```mermaid
flowchart LR
  subgraph computer["the operator's computer"]
    server[server process] --> db[(database file)]
  end
  server --> github[GitHub]
  github -.->|"webhook, optional"| server
  server --> host[machine host]
  subgraph hosted[Docker on the same computer, or an impz host]
    host --> machines[one machine per preview]
  end
```

One server process runs per database: it holds a lock on the file, and a second process on the same
file refuses to start. The server listens for the API and the links on one address. A webhook gets a
listener of its own, so an operator can expose it and keep the API private.

- [Machines](./machines.md) covers what the server relies on from every machine host, and where
  Docker and impz differ.

## What is stored

The database holds a record for each preview and its newest build log. The server asks for the rest
from the system that owns it: GitHub knows which pull requests are open, and the machine host knows
which machines are awake. A change that happens while the server is down therefore isn't missed.

- [Pull requests](./pull-requests.md) covers how previews follow GitHub.

## Trust

- [Access](./access.md) covers who can call the server, whose code runs in a preview, and what that
  code can reach.
