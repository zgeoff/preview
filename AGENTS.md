# Agent Guidelines

This repo is stickybeak, a self-hosted service that deploys a pushed commit of a repo as a throwaway
preview.
Hand back a pull request into `main` with green CI.

## Vision

Aim every design, build and review decision at these goals:

- Once the operator allows a project's repo, someone adds it by committing one Compose file. The
  service holds no code for any one project.
- A person or an agent asks for a preview of a pushed commit, and gets a link that opens the running
  app.
- An agent can read a preview's logs, query its database and run commands in it with one token, and
  needs no account on the machine host.
- The service only deploys previews. It holds no model budget, no test control and no sign-in for
  the apps it runs.
- An idle preview sleeps by itself. A preview ends by itself when its pull request closes or its time
  runs out, and gives back its disk.
- Anyone can run stickybeak on hardware they control, with or without impz.

## Required reading

The rules a task needs are not repeated here. Load the skill for the work before starting it. The
shared skills come from your agent's own install.

| Skill             | Load before                                                                 |
| ----------------- | --------------------------------------------------------------------------- |
| `code-style`      | writing, reviewing, or renaming any TypeScript                              |
| `testing`         | designing, writing, or reviewing tests                                      |
| `architecture`    | adding a package, a dependency between packages, a table or a loop          |
| `docs-writing`    | writing or editing any committed prose: `docs/`, READMEs, this file, skills |
| `ci-design`       | adding, changing, or reviewing a workflow, a job or a step                  |
| `skill-writing`   | writing or editing a skill                                                  |
| `cold-read`       | checking a skill you wrote or changed, before its PR                        |
| `deslop`          | editing the prose of a skill you wrote or changed, before its PR            |

Change a shared skill in [zgeoff/skills](https://github.com/zgeoff/skills), never here. Put a rule
of this repo's own about code, tests, docs or CI in a `project-<name>` skill beside the shared skill
on that topic. Before you write a design or a decision record, load the `design-docs` skill.

When you write or edit a skill of this repo's own, such as a project skill:

1. Load the `skill-writing`, `cold-read` and `deslop` skills.
2. Do every step in the "Check it" section of the `skill-writing` skill. In its last step, tick the
   Deslop and Cold read lines of the PR template's `## Checks` section, each with the short hash of
   the commit you checked, and leave the chex line for CI.

## Repo structure

stickybeak is one Bun workspace. Every package takes the name `@stickybeak/<folder>`.

```text
apps/              programs a person or an agent runs
  cli/             the stickybeak command, with its snapshot in cli.json
services/          the deployed programs
  server/          the preview service: config, API, links, loops
modules/           domain rules, with no I/O
  previews/        every preview rule, and the ports it reaches other systems through
adapters/          one outside system each
  code-host-github/       commits, pull requests and comments on GitHub
  machine-host-docker/    machines as privileged containers on Docker
  machine-host-impz/      machines as imps on an impz host
  preview-store-sqlite/   the preview records in SQLite
libs/              shared code that belongs to no domain
  contract/        the API contract, with its snapshot in openapi.json
images/            images the service's machines run, built outside the workspace
  machine/         the impz machine image: impz's base plus Docker Compose
scripts/           snapshot writers, and the steps of the image and release jobs
```

A release ships 2 npm packages, `@stickybeak/cli` and `@stickybeak/server`, and 2 images: the
server's, from `services/server/Dockerfile`, and the machine image. Each package is one bundle that
holds every package it imports, so those 2 packages alone are public. List what a package bundles
under its `devDependencies`. To release, follow [Release stickybeak](./docs/runbooks/release.md).

The `zgeoff/import-zones` rule in `.oxlintrc.json` refuses an import that crosses these folders the
wrong way.

## Packages

- Every external version lives once, in the root `workspaces.catalog`. A package writes `"catalog:"`
  for an external dependency and `"workspace:*"` for an internal one.
- Pin exact versions, with no `^` or `~` ranges. `bun add` saves exact versions; apply the same rule
  to hand-written edits.

## Commands

- Rerun the test files you're working on by naming them. The pre-push hook runs the related tests of
  the files you push, so don't run `bun run test:related` by hand first. Leave folders, lanes and whole
  suites to CI, because on a small host they are slow and can time out tests your change didn't
  break.
- `bun run format` fixes formatting.
- After a change to the contract or the CLI config, run `bun scripts/write-openapi-snapshot.ts` and
  `bun scripts/write-cli-snapshot.ts`, then commit both files.
- After a change to a migration, run `bun scripts/write-store-types.ts`, then commit `types.ts`.
- Run the end-to-end test with `bun run test:e2e services/server/e2e/journey-preview.test.ts`.
- lefthook fixes the staged files before a commit. Before a push, it runs the chex baseline, which
  lints the files you changed, typechecks, runs their related tests and runs the docs checks. Fix
  what it reports. Run the docs checks when a skill you load says to.
- Run `bun run lint` and `bun run typecheck` over the whole repo whenever you want a check. Each
  takes seconds.
- Leave `bun run lint:full`, the type-aware lint, to CI. It can run out of memory on a small host.

## Commits and pull requests

- Every change reaches `main` through a pull request from its own branch. Open it with the repo's
  pull request template.
- Write each commit message and PR title as a Conventional Commit in the imperative mood, such as
  "add X". A squash merge makes the PR title the commit subject.
- Write the subject in lower case, file names included, such as `docs: update agents.md`. commitlint
  and the PR-title check reject a capital letter.
- Never add attribution lines, such as co-author trailers or generator notes.
