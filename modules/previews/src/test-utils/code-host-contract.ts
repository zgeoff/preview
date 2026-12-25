import { expect } from 'bun:test';
import type { CodeHost } from '../types.ts';

export interface CodeHostHarness {
  readonly codeHost: CodeHost;
  readonly repo: string;

  // A branch named `main` with these two commits, the newest last, each with a
  // `preview/compose.yaml` that reads `services: {}`.
  readonly earlier: string;
  readonly newest: string;

  // A commit that `main` does not hold.
  readonly elsewhere: string;

  // The number of an open pull request whose head is `elsewhere`.
  readonly pullRequest: number;
}

// The tests that every code host passes.
export const codeHostContract: readonly (readonly [
  string,
  (setup: () => Promise<CodeHostHarness>) => Promise<void>,
])[] = [
  [
    'resolves a branch to its newest commit',
    async (setup) => {
      const ctx = await setup();
      const resolved = await ctx.codeHost.resolveCommit({ repo: ctx.repo, ref: 'main' });

      expect(resolved).toStrictEqual({ kind: 'found', commit: ctx.newest });
    },
  ],

  [
    "resolves a commit in the ref's history",
    async (setup) => {
      const ctx = await setup();

      const resolved = await ctx.codeHost.resolveCommit({
        repo: ctx.repo,
        ref: 'main',
        commit: ctx.earlier,
      });

      expect(resolved).toStrictEqual({ kind: 'found', commit: ctx.earlier });
    },
  ],

  [
    "refuses a commit outside the ref's history",
    async (setup) => {
      const ctx = await setup();

      const resolved = await ctx.codeHost.resolveCommit({
        repo: ctx.repo,
        ref: 'main',
        commit: ctx.elsewhere,
      });

      expect(resolved).toStrictEqual({ kind: 'commit-not-in-ref' });
    },
  ],

  [
    'finds no ref of an unknown name',
    async (setup) => {
      const ctx = await setup();
      const resolved = await ctx.codeHost.resolveCommit({ repo: ctx.repo, ref: 'nowhere' });

      expect(resolved).toStrictEqual({ kind: 'ref-not-found' });
    },
  ],

  [
    'reads a file at a commit, and null for a missing one',
    async (setup) => {
      const ctx = await setup();

      const at = { repo: ctx.repo, commit: ctx.newest };

      const found = await ctx.codeHost.readFile({ ...at, path: 'preview/compose.yaml' });
      const missing = await ctx.codeHost.readFile({ ...at, path: 'preview/none.yaml' });

      expect({ found, missing }).toStrictEqual({ found: 'services: {}', missing: null });
    },
  ],

  [
    "reads a commit's files as a gzip stream",
    async (setup) => {
      const ctx = await setup();
      const source = await ctx.codeHost.readSource({ repo: ctx.repo, commit: ctx.newest });

      const buffer = await new Response(source).arrayBuffer();

      const bytes = new Uint8Array(buffer);

      expect({ first: bytes[0], second: bytes[1] }).toStrictEqual({ first: 0x1f, second: 0x8b });
    },
  ],

  [
    'lists the open pull requests and says which are open',
    async (setup) => {
      const ctx = await setup();
      const listed = await ctx.codeHost.listPullRequests(ctx.repo);

      const isOpen = await ctx.codeHost.isPullRequestOpen({
        repo: ctx.repo,
        number: ctx.pullRequest,
      });

      const isOtherOpen = await ctx.codeHost.isPullRequestOpen({
        repo: ctx.repo,
        number: ctx.pullRequest + 1,
      });

      expect({ listed, isOpen, isOtherOpen }).toStrictEqual({
        listed: [{ number: ctx.pullRequest, headCommit: ctx.elsewhere }],
        isOpen: true,
        isOtherOpen: false,
      });
    },
  ],
];
