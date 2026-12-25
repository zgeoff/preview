# Agent Guidelines

This repo is stickybeak, a self-hosted service that deploys a pushed commit of a repo as a throwaway
preview. The service is not built yet. Hand back a pull request into `main` with green CI.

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

stickybeak is one Bun workspace.

```text
services/        the deployed programs
  server/        the preview service, which holds only a start-up message so far
```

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
