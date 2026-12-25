# GitHub

The service reads commits and pull requests from GitHub, and keeps one comment with the preview's
link on each pull request. It learns about pull requests by asking GitHub on a timer. A webhook only
makes it ask sooner, so a missed delivery delays an update and never loses one.

## Shape

```mermaid
flowchart LR
  timer -->|"every repo"| read[read pull requests]
  webhook -->|"one repo"| read
  read --> sync[update the preview records]
  sync --> comment[write the comment]
  deploy -->|"compose file, source"| github[GitHub]
  read --> github
```

## Contracts

```ts
// The previews module. Adapters: GitHub, and an in-memory fake for tests.
interface CodeHost {
  // The repos the App is installed on that the config allows.
  listRepos(): Promise<string[]>;

  // Open pull requests whose branch is in the repo itself.
  listPullRequests(repo: string): Promise<PullRequest[]>;

  isPullRequestOpen(input: { repo: string; number: number }): Promise<boolean>;

  // The commit to deploy. With `commit`, checks that it is in the ref's history.
  resolveCommit(input: { repo: string; ref: string; commit?: string }): Promise<
    | { kind: 'found'; commit: string }
    | { kind: 'ref-not-found' }
    | { kind: 'commit-not-in-ref' }
  >;

  // null when the commit has no such file
  readFile(input: { repo: string; commit: string; path: string }): Promise<string | null>;

  // The commit's files as a gzipped tar with one top folder.
  readSource(input: { repo: string; commit: string }): Promise<ReadableStream<Uint8Array>>;

  // Edits the service's comment on the pull request, or posts it.
  writeComment(input: { repo: string; pullRequest: number; body: string }): Promise<void>;
}

interface PullRequest {
  number: number;
  headCommit: string;
}
```

```ts
// services/server: the `github` section of the config file.
interface GitHubConfig {
  appClientID: string;
  appKeyFile: string;
  webhook?: { listen: string; secretFile: string }; // absent, the service only polls
  pollEvery?: Duration; // default 5m with a webhook, 1m without
}
```

```md
<!-- preview -->
**Preview:** [open](https://…/open/pv_k3f9x2) to run `f52ca45`. A push updates it the next time you
open it.
```

The comment names the preview's `commit`. Its text changes on a push, when the preview ends, and
when a new preview takes its place.

## Constraints

- Every update to a pull request's preview goes through one function, whether a poll or a webhook
  asked for it.
- A webhook delivery only names a repo to read again. The service takes no commit, state or number
  from it, so an old or repeated delivery does no harm.
- The service checks a delivery's signature before it parses the body, and answers `401` when it
  doesn't match. It refuses a body over 1 MiB, or one that takes over 10 seconds to arrive, before
  reading the rest.
- The webhook has a listener of its own that serves `POST /webhook` and nothing else, so an operator
  can make it public while the API stays private.
- An open pull request gets a preview when its head commit has `preview/compose.yaml` and it has no
  live preview, unless a caller ended one for the same head commit since the pull request last
  opened.
- A push that removes the file ends the preview.
- When a preview's pull request is missing from the list, the service asks `isPullRequestOpen`, and
  ends the preview only when the answer is false. The list can change while the service reads it.
- One read of a repo runs at a time. A delivery that arrives during one asks for one more.
- A failed read of a repo changes nothing for that repo, so an outage at GitHub ends no preview.
- A pull request from a fork gets no preview, because its code would run with the repo's secrets.
- The service edits only a comment that its own App wrote and that holds the marker.
- The service writes the comment again only when its text changes. A failed write leaves the preview
  as it is, and the next read of the repo tries again.
- When a pull request's preview ends, its comment says so and drops the link.
- Each installation token reaches one repo, except the one that lists an owner's repos for `acme/*`,
  which can read only metadata. The service keeps tokens in memory until they expire, and sends none
  to a machine.
- The App needs read access to contents, and write access to pull requests.
- Tests run the adapter against `createFakeGitHub` in `@zgeoff/testing`, with the repo seeded as
  private, so a request sent without a token fails.

## Designer's calls and assumptions

- **Polling is the source of truth, and the webhook is a hint.** Acting on each delivery would lose
  a close that arrives while the service is down, and the machine would then stay forever. Polling
  also lets someone run the service on a computer that GitHub can't reach.
- **`resolveCommit` uses GitHub's compare endpoint.** Comparing `<commit>...<ref>` answers `ahead`
  or `identical` for a commit in the ref's history. For a fork's commit that the parent repo also
  served, it answered `behind` (checked 2026-12).
- **Assumes the poll fits GitHub's rate limit.** An installation gets at least 5,000 requests an
  hour, and 20 repos polled each minute use 1,200 for the lists. The service reads the Compose file
  only for a head commit it hasn't seen. The builder counts the requests of an hour with 20 repos.
  When they pass 2,500, the builder raises the default of `pollEvery`.

## Accepted risks

- **A closed pull request's preview lives a few minutes longer when a delivery is lost.** Nobody is
  harmed, and the next poll ends it.

## Builder decides

- How the service signs in as the App.
- How a poll spreads its requests.

## Out of scope

- Another code host. The port leaves room for one.
- GitHub's own deployments and commit statuses. The comment holds the link.
