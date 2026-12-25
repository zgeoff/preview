# Access

The server runs other people's commits on the operator's hardware, sometimes with a secret beside
them. It trusts the code of whoever can push to an allowed repo, and nobody else's. The operator
puts the server on a private network: the API needs a token, and a preview's link doesn't.

[Machines](./machines.md) owns how a machine is isolated from its host. The guide to
[configure the server](../guides/configure-the-server.md) shows an operator the keys.

## Callers of the API

The config holds only the SHA-256 of each token. The server checks the token before it reads the
call, so a caller without one can't learn which previews exist. A token can do everything on every
preview, because the agents that hold one can already push code to the repos it deploys.

## The link

Whoever can reach the server and knows a link can deploy, wake and view that preview, and read the
end of its build log. A link is meant to be passed around, and it opens in a browser that holds no
token.

A web page elsewhere could make a visitor's browser request a link. The server refuses a request
that the browser marks as anything but a page of its own, such as an image, a frame or a prefetch.
It takes a retry only as a `POST` that the browser marks as coming from the server's own origin. A
script sends no such marks, so it can follow a link.

Build output and failures come from the previewed code. The link's pages show both as escaped text
under a policy that runs no script, so a build log can't act in the visitor's browser.

## Whose code runs

- A pull request from a fork gets no preview, because anyone can open one, and its code would run
  with the repo's secrets.
- A caller names a branch or a tag, and a commit only beside one. GitHub serves a fork's commits
  through the parent repo by their SHA, so the server checks that the commit is in the history of
  the ref. [0004](../decisions/0004-a-commit-is-deployed-through-a-ref.md) records the choice.

## Secrets

Only the server's config gives a secret to a repo, so no commit can give itself one.
[0005](../decisions/0005-only-the-config-gives-a-repo-a-secret.md) records the choice.

What a preview sees depends on the machine host. On Docker the preview's code can read the value. On
impz the machine gets a placeholder, and impz adds the value to requests on their way out. An impz
machine reaches the internet and no private address, except where the operator points a secret at
one.

A container keeps the environment it started with. When the config gives a repo another list of
secrets, the server applies the list to each idle machine of that repo and puts it to sleep, and
tries again until the host confirms both. It deletes a machine on which no deploy has reached the
build. Until a wake or a deploy has started the stack with the new list, a command or a service log
wakes the stack first, so neither reaches a container that still holds a removed value.

A stack passes the proxy that adds the value on to its own containers. The server never rewrites a
repo's Compose file to do it, because the file that runs would then differ from the file in the
repo.

## Limits of the isolation

On Docker nothing but trust keeps a preview's code from the operator's computer, as
[Machines](./machines.md#docker) explains. On impz every preview's address shares a parent domain,
so an app that sets a cookie for that domain sends it to the other previews too.

## GitHub's credentials

The server reads the source itself and sends the files into the machine, so no GitHub credential
enters a machine. [0006](../decisions/0006-the-server-sends-the-source.md) records the choice.

A token that the server uses to read or comment on a repo reaches that repo alone. The token that
lists the repos behind `<owner>/*` covers them all, and can read only metadata.

## The server's own log

While the server runs, its log gives a caught error's name and code and never its message, because a
message can hold a command's output or a secret.
