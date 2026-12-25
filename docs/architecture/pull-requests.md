# Pull requests

Previews follow a repo's pull requests by reading them. The server asks GitHub on a timer for each
repo's open pull requests, and brings that repo's previews and comments into line with the answer. A
webhook only makes the server ask sooner. A lost delivery therefore delays an update and never loses
one, and a server that GitHub can't reach still works.

```mermaid
flowchart LR
  timer -->|"every repo"| read[read the repo's pull requests]
  webhook -->|"one repo"| read
  read --> change[change the previews]
  change --> comment[write the comments]
```

[Previews](./previews.md) owns what a preview does once it exists, and [Access](./access.md) owns
why a fork's pull request gets none.

## One read of a repo

The timer and the webhook start the same read, so there is one place where a pull request changes a
preview. One read of a repo runs at a time, and a delivery that arrives during one asks for one more
after it, because the running read may have passed the change already.

A read collects everything it needs before it changes anything, so a GitHub outage halfway changes
nothing and ends no preview. A pull request that is missing from the list isn't taken as closed. The
list can shift between its pages, so the server asks about that one pull request and ends the
preview only when GitHub says that it is closed.

The server takes one thing from a webhook delivery, the name of the repo to read, and only after the
signature matches. An old or repeated delivery can therefore cause one more read and nothing else.

## Which pull requests get a preview

An open pull request gets a preview when its branch is in the repo itself and its newest commit has
the Compose file. A push that removes the file ends the preview.

When a caller ends the preview of an open pull request, the next read would make another. The ended
record prevents that for the same commit, until a push brings a new commit or the pull request
closes and reopens.

## The comment

Each pull request has one comment with the preview's link, and the server edits it in place. The
server finds the comment by a hidden marker in its text and by its author, so it never edits a
person's comment that quotes the marker.

The record keeps the text as last written, and the server writes only when the text changes. A write
that fails leaves the old text in the record, so the next read tries again.
