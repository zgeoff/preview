import { expect, test } from 'bun:test';
import { generateKeyPairSync } from 'node:crypto';
import { join } from 'node:path';
import { sourceTarFlags } from '@stickybeak/previews';
import type { RepoConfig } from '@stickybeak/previews';
import { codeHostContract } from '@stickybeak/previews/test-utils';
import { toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { createGitHubCodeHost } from './create-github-code-host.ts';
import { createTestApp } from './test-utils/create-test-app.ts';

async function setupTest(options: { maxPageSize?: number } = {}) {
  const app = await createTestApp(options);

  app.github.repos.seed({
    fullName: 'acme/greenhouse',
    private: true,
    files: { 'preview/compose.yaml': 'services: {}' },
  });

  const main = app.github.branches.read({ repo: 'acme/greenhouse', name: 'main' });

  invariant(main !== undefined);

  const createCodeHost = async (repos: readonly RepoConfig[]) => {
    const created = await createGitHubCodeHost({
      appClientID: app.appClientID,
      appKeyFile: app.appKeyFile,
      repos,
      fetch: app.fetch,
      clock: app.clock,
    });

    invariant(created.kind === 'ok');

    return created.codeHost;
  };

  const codeHost = await createCodeHost([{ name: 'acme/greenhouse' }]);

  // `head` is the commit at the head of the repo's `main`
  return { ...app, createCodeHost, codeHost, head: main.sha };
}

test.each(codeHostContract)('it %s', async (_name, run) => {
  await run(async () => {
    const ctx = await setupTest();

    const repo = 'acme/greenhouse';

    const newest = ctx.github.commits.seed({
      repo,
      parents: [ctx.head],
      files: { 'notes.txt': 'second' },
    }).sha;

    ctx.github.branches.update({ repo, name: 'main' }, { sha: newest });

    const pull = ctx.github.pulls.seed({ repo, head: 'glaze', files: { 'glaze.txt': 'blue' } });

    return {
      codeHost: ctx.codeHost,
      repo,
      earlier: ctx.head,
      newest,
      elsewhere: pull.headSHA,
      pullRequest: pull.number,
    };
  });
});

test.each(['1f2e3d4', 'mallory:main', 'refs/pull/1/head', '../../main'])(
  'it finds no ref of the name %s',
  async (ref) => {
    const ctx = await setupTest();

    ctx.github.pulls.seed({
      repo: 'acme/greenhouse',
      headRepo: 'mallory/greenhouse',
      head: 'main',
      files: { 'evil.txt': 'evil' },
    });

    const resolved = await ctx.codeHost.resolveCommit({ repo: 'acme/greenhouse', ref });

    expect(resolved).toStrictEqual({ kind: 'ref-not-found' });
  },
);

test('it refuses a full SHA given as the ref', async () => {
  const ctx = await setupTest();
  const resolved = await ctx.codeHost.resolveCommit({ repo: 'acme/greenhouse', ref: ctx.head });

  expect(resolved).toStrictEqual({ kind: 'ref-not-found' });
});

test("it refuses a fork's commit as outside the ref", async () => {
  const ctx = await setupTest();

  const pull = ctx.github.pulls.seed({
    repo: 'acme/greenhouse',
    headRepo: 'mallory/greenhouse',
    head: 'sneak',
    files: { 'evil.txt': 'evil' },
  });

  const resolved = await ctx.codeHost.resolveCommit({
    repo: 'acme/greenhouse',
    ref: 'main',
    commit: pull.headSHA,
  });

  expect(resolved).toStrictEqual({ kind: 'commit-not-in-ref' });
});

test.each([
  ['a branch over a tag of the same name', 'v1', 'branch'],
  ['the branch that a full branch ref names', 'refs/heads/v1', 'branch'],
  ['the tag that a full tag ref names', 'refs/tags/v1', 'tag'],
  ['a lightweight tag that no branch shares a name with', 'v2', 'tag'],
] as const)('it resolves %s', async (_title, ref, wanted) => {
  const ctx = await setupTest();

  const repo = 'acme/greenhouse';

  ctx.github.tags.seed({ repo, name: 'v1' });
  ctx.github.tags.seed({ repo, name: 'v2' });

  const branched = ctx.github.branches.seed({ repo, name: 'v1', files: { 'a.txt': 'a' } }).sha;

  const resolved = await ctx.codeHost.resolveCommit({ repo, ref });

  expect(resolved).toStrictEqual({
    kind: 'found',
    commit: wanted === 'tag' ? ctx.head : branched,
  });
});

test('it lists the pull requests of every page and leaves out those from forks', async () => {
  const ctx = await setupTest({ maxPageSize: 2 });

  const repo = 'acme/greenhouse';

  const own = [1, 2, 3].map((index) =>
    ctx.github.pulls.seed({ repo, head: `change-${index}`, files: { 'a.txt': `${index}` } }),
  );

  ctx.github.pulls.seed({
    repo,
    headRepo: 'mallory/greenhouse',
    head: 'sneak',
    files: { 'evil.txt': 'evil' },
  });

  const listed = await ctx.codeHost.listPullRequests(repo);

  expect(listed).toIncludeSameMembers(
    own.map((pull) => ({ number: pull.number, headCommit: pull.headSHA })),
  );
});

test('it fails the list of pull requests of a repo it cannot see', async () => {
  const ctx = await setupTest();
  const settled = await toSettledResult(ctx.codeHost.listPullRequests('acme/kiln'));

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringContaining('the App is not installed on acme/kiln') },
  });
});

test("it lists the config's repos that the App is installed on", async () => {
  const ctx = await setupTest();

  ctx.github.repos.seed({ fullName: 'globex/reactor', private: true });

  const codeHost = await ctx.createCodeHost([
    { name: 'acme/greenhouse' },
    { name: 'acme/missing' },
    { name: 'globex/reactor' },
  ]);

  const repos = await codeHost.listRepos();

  expect(repos).toStrictEqual(['acme/greenhouse']);
});

test("it lists an owner's repos for a wildcard, with a token that reads only metadata", async () => {
  const ctx = await setupTest();

  ctx.github.repos.seed({ fullName: 'acme/kiln', private: true });

  const codeHost = await ctx.createCodeHost([{ name: 'acme/*' }, { name: 'initech/*' }]);
  const repos = await codeHost.listRepos();

  const permissions = ctx.github.tokens.list().map((token) => token.permissions);

  expect({ repos, permissions }).toStrictEqual({
    repos: ['acme/greenhouse', 'acme/kiln'],
    permissions: [{ metadata: 'read' }],
  });
});

test('it mints one token for a repo, with contents read and pull requests write', async () => {
  const ctx = await setupTest();

  await Promise.all([
    ctx.codeHost.listPullRequests('acme/greenhouse'),
    ctx.codeHost.listPullRequests('acme/greenhouse'),
  ]);

  expect(ctx.github.tokens.list()).toMatchObject([
    { repos: ['acme/greenhouse'], permissions: { contents: 'read', pull_requests: 'write' } },
  ]);
});

test('it renews a token before it expires', async () => {
  const ctx = await setupTest();

  await ctx.codeHost.listPullRequests('acme/greenhouse');

  ctx.clock.advance(56 * 60_000);

  await ctx.codeHost.listPullRequests('acme/greenhouse');

  expect(ctx.github.tokens.list()).toHaveLength(2);
});

test('it signs in with a key in the PKCS#1 form that GitHub issues', async () => {
  const ctx = await setupTest();

  const key = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  }).privateKey;

  ctx.github.apps.update(ctx.appID, { privateKey: key });

  await Bun.write(ctx.appKeyFile, key);

  const codeHost = await ctx.createCodeHost([{ name: 'acme/greenhouse' }]);
  const listed = await codeHost.listPullRequests('acme/greenhouse');

  expect(listed).toStrictEqual([]);
});

test.each([
  ['no-key-file', null],
  ['not-a-key', 'hello'],
] as const)('it answers %s for a key file it cannot use', async (kind, text) => {
  const ctx = await setupTest();

  const appKeyFile = join(createTempDir('bad-key').path, 'app.pem');

  if (text !== null) {
    await Bun.write(appKeyFile, text);
  }

  const created = await createGitHubCodeHost({
    appClientID: ctx.appClientID,
    appKeyFile,
    repos: [],
    fetch: ctx.fetch,
    clock: ctx.clock,
  });

  expect(created).toStrictEqual({ kind });
});

test('it streams source that the deploy step unpacks with the files at the root', async () => {
  const ctx = await setupTest();

  const repo = 'acme/greenhouse';

  const commit = ctx.github.commits.seed({
    repo,
    parents: [ctx.head],
    files: { 'web/server.ts': 'serve()' },
  }).sha;

  const source = await ctx.codeHost.readSource({ repo, commit });

  const folder = createTempDir('unpacked');
  const tar = Bun.spawn(['tar', ...sourceTarFlags, '-C', folder.path], { stdin: source });

  await tar.exited;

  const files = await Array.fromAsync(new Bun.Glob('**/*').scan({ cwd: folder.path }));

  expect({
    exitCode: tar.exitCode,
    files: files.toSorted(),
    authorization: ctx.github.requests.at(-1)?.headers['authorization'],
  }).toStrictEqual({
    exitCode: 0,
    files: ['preview/compose.yaml', 'web/server.ts'],
    authorization: undefined,
  });
});

test('it posts a comment, then edits its own', async () => {
  const ctx = await setupTest();

  const repo = 'acme/greenhouse';
  const pull = ctx.github.pulls.seed({ repo, files: { 'a.txt': 'a' } });
  const at = { repo, pullRequest: pull.number };

  await ctx.codeHost.writeComment({ ...at, body: '<!-- preview -->\nfirst' });
  await ctx.codeHost.writeComment({ ...at, body: '<!-- preview -->\nsecond' });

  expect(ctx.github.issueComments.list()).toMatchObject([
    { body: '<!-- preview -->\nsecond', author: 'stickybeak-kiln[bot]' },
  ]);
});

test("it leaves alone a person's comment that holds the marker", async () => {
  const ctx = await setupTest();

  const repo = 'acme/greenhouse';
  const pull = ctx.github.pulls.seed({ repo, files: { 'a.txt': 'a' } });

  ctx.github.issueComments.seed({
    repo,
    number: pull.number,
    author: 'mira',
    body: '<!-- preview --> quoted',
  });

  const at = { repo, pullRequest: pull.number };

  await ctx.codeHost.writeComment({ ...at, body: '<!-- preview -->\nmine' });

  expect(ctx.github.issueComments.list().map((comment) => comment.body)).toStrictEqual([
    '<!-- preview --> quoted',
    '<!-- preview -->\nmine',
  ]);
});

test('it waits the time GitHub names on a rate limit, and asks once more', async () => {
  const ctx = await setupTest();

  let refusals = 1;

  ctx.github.intercept((request, answer) => {
    if (request.url.includes('/pulls') && refusals > 0) {
      refusals -= 1;

      return new Response('slow down', { status: 429, headers: { 'retry-after': '60' } });
    }

    return answer();
  });

  const listing = ctx.codeHost.listPullRequests('acme/greenhouse');

  await waitFor(() => {
    expect(ctx.clock.delays).toContain(60_000);
  });

  ctx.clock.advance(60_000);

  const listed = await listing;

  expect(listed).toStrictEqual([]);
});

test.each([
  ['a wait over 60 seconds', 429, [['retry-after', '61']]],
  [
    'a spent limit that resets later',
    403,
    [
      ['x-ratelimit-remaining', '0'],
      ['x-ratelimit-reset', '9999999999'],
    ],
  ],
  ['a limit that names no time', 429, []],
] as const)('it fails at once on %s', async (_title, status, headers) => {
  const ctx = await setupTest();

  ctx.github.intercept(
    () =>
      new Response('secret details', {
        status,
        headers: new Headers(headers.map(([name, value]) => [name, value])),
      }),
  );

  const settled = await toSettledResult(ctx.codeHost.listPullRequests('acme/greenhouse'));

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: { message: "GitHub's rate limit refused GET /repos/acme/greenhouse/installation" },
  });
});

test('it gives up on a request after 30 seconds', async () => {
  const ctx = await setupTest();

  ctx.github.intercept(() => Promise.withResolvers<Response>().promise);

  const listing = toSettledResult(ctx.codeHost.listPullRequests('acme/greenhouse'));

  await waitFor(() => {
    expect(ctx.github.requests).toHaveLength(1);
  });

  ctx.clock.advance(30_000);

  const settled = await listing;

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: {
      message: 'GitHub did not answer within 30 seconds: GET /repos/acme/greenhouse/installation',
    },
  });
});

test('it names neither the body nor the address of a failed download in its error', async () => {
  const ctx = await setupTest();

  ctx.github.intercept((request, answer) =>
    request.url.startsWith('https://codeload.github.com/')
      ? new Response('secret details', { status: 500 })
      : answer(),
  );

  const settled = await toSettledResult(
    ctx.codeHost.readSource({ repo: 'acme/greenhouse', commit: ctx.head }),
  );

  expect(settled).toMatchObject({
    status: 'rejected',
    reason: {
      message: expect.stringMatching(
        /^GitHub answered 500 to the archive of GET \/repos\/acme\/greenhouse\/tarball\/[\da-f]{40}$/u,
      ),
    },
  });
});

test.each([
  ['a pull request', 'pulls'],
  ['a file', 'contents'],
])(
  'it fails the read of %s of a repo the App lost, which GitHub answers as missing',
  async (_title, kind) => {
    const ctx = await setupTest();

    const repo = 'acme/greenhouse';

    await ctx.codeHost.listPullRequests(repo);

    ctx.github.intercept(() => new Response('Not Found', { status: 404 }));

    const read: Promise<unknown> =
      kind === 'pulls'
        ? ctx.codeHost.isPullRequestOpen({ repo, number: 1 })
        : ctx.codeHost.readFile({ repo, commit: ctx.head, path: 'preview/compose.yaml' });

    const settled = await toSettledResult(read);

    expect(settled).toMatchObject({
      status: 'rejected',
      reason: { message: expect.stringContaining('GitHub answered 404') },
    });
  },
);

test('it reads a pull request again when access to its repo came back after a 404', async () => {
  const ctx = await setupTest();

  const repo = 'acme/greenhouse';
  const pull = ctx.github.pulls.seed({ repo, files: { 'a.txt': 'a' } });
  let refusals = 1;

  ctx.github.intercept((request, answer) => {
    if (request.url.endsWith(`/pulls/${pull.number}`) && refusals > 0) {
      refusals -= 1;

      return new Response('Not Found', { status: 404 });
    }

    return answer();
  });

  const isOpen = await ctx.codeHost.isPullRequestOpen({ repo, number: pull.number });

  expect({ isOpen, refusals }).toStrictEqual({ isOpen: true, refusals: 0 });
});

test.each([
  ['the request for its address', 'https://api.github.com/'],
  ['the download', 'https://codeload.github.com/'],
])('it asks once more when a rate limit refuses %s of an archive', async (_title, origin) => {
  const ctx = await setupTest();

  let refusals = 1;

  ctx.github.intercept((request, answer) => {
    const isArchive =
      request.url.startsWith(origin) && /\/(?:tarball|legacy\.tar\.gz)\//u.test(request.url);

    if (isArchive && refusals > 0) {
      refusals -= 1;

      return new Response('slow down', { status: 429, headers: { 'retry-after': '0' } });
    }

    return answer();
  });

  const reading = ctx.codeHost.readSource({ repo: 'acme/greenhouse', commit: ctx.head });

  await waitFor(() => {
    expect(ctx.clock.delays).toContain(0);
  });

  ctx.clock.advance(0);

  const source = await reading;

  const bytes = await new Response(source).bytes();

  expect({ refusals, isEmpty: bytes.length === 0 }).toStrictEqual({ refusals: 0, isEmpty: false });
});

test('it follows the redirect to an archive whose own body never ends, and cancels that body', async () => {
  const ctx = await setupTest();

  const cancelled = Promise.withResolvers<string>();

  ctx.github.intercept(async (request, answer) => {
    const own = await answer();

    return request.url.includes('/tarball/')
      ? new Response(
          new ReadableStream({
            cancel: () => {
              cancelled.resolve('cancelled');
            },
          }),
          { status: own.status, headers: own.headers },
        )
      : own;
  });

  const source = await ctx.codeHost.readSource({ repo: 'acme/greenhouse', commit: ctx.head });

  const bytes = await new Response(source).bytes();

  expect({ isEmpty: bytes.length === 0, body: await cancelled.promise }).toStrictEqual({
    isEmpty: false,
    body: 'cancelled',
  });
});

test.each([
  ['the request for its address', 'https://api.github.com/', 429, [['retry-after', '0']]],
  ['the download', 'https://codeload.github.com/', 429, [['retry-after', '0']]],
  [
    'the download with a spent limit',
    'https://codeload.github.com/',
    403,
    [
      ['x-ratelimit-remaining', '0'],
      ['x-ratelimit-reset', '0'],
    ],
  ],
] as const)(
  'it asks once more for an archive when the body of a rate limit never ends on %s',
  async (_title, origin, status, headers) => {
    const ctx = await setupTest();

    let refusals = 1;

    ctx.github.intercept((request, answer) => {
      const isArchive =
        request.url.startsWith(origin) && /\/(?:tarball|legacy\.tar\.gz)\//u.test(request.url);

      if (isArchive && refusals > 0) {
        refusals -= 1;

        return new Response(new ReadableStream(), {
          status,
          headers: new Headers(headers.map(([name, value]) => [name, value])),
        });
      }

      return answer();
    });

    const reading = ctx.codeHost.readSource({ repo: 'acme/greenhouse', commit: ctx.head });

    await waitFor(() => {
      expect(ctx.clock.delays).toContain(0);
    });

    ctx.clock.advance(0);

    const source = await reading;

    const bytes = await new Response(source).bytes();

    expect({ refusals, isEmpty: bytes.length === 0 }).toStrictEqual({
      refusals: 0,
      isEmpty: false,
    });
  },
);

test.each([
  ['the request for its address', 'https://api.github.com/', ''],
  ['the download', 'https://codeload.github.com/', 'the archive of '],
])(
  'it reads a rate limit from the body of a 403 to %s of an archive',
  async (_title, origin, prefix) => {
    const ctx = await setupTest();

    ctx.github.intercept((request, answer) => {
      const isArchive =
        request.url.startsWith(origin) && /\/(?:tarball|legacy\.tar\.gz)\//u.test(request.url);

      return isArchive ? new Response('a secondary rate limit', { status: 403 }) : answer();
    });

    const settled = await toSettledResult(
      ctx.codeHost.readSource({ repo: 'acme/greenhouse', commit: ctx.head }),
    );

    expect(settled).toMatchObject({
      status: 'rejected',
      reason: {
        message: expect.stringContaining(
          `GitHub's rate limit refused ${prefix}GET /repos/acme/greenhouse/tarball/`,
        ),
      },
    });
  },
);

test('it lists a repo once, under the exact entry, however the config spells its owner', async () => {
  const ctx = await setupTest();
  const codeHost = await ctx.createCodeHost([{ name: 'Acme/*' }, { name: 'acme/Greenhouse' }]);

  ctx.github.repos.seed({ fullName: 'acme/kiln', private: true });

  const repos = await codeHost.listRepos();

  expect(repos).toStrictEqual(['acme/Greenhouse', 'Acme/kiln']);
});

test('it answers unreadable-key-file for a key file it cannot read', async () => {
  const ctx = await setupTest();

  const created = await createGitHubCodeHost({
    appClientID: ctx.appClientID,
    appKeyFile: createTempDir('key-folder').path,
    repos: [],
    fetch: ctx.fetch,
    clock: ctx.clock,
  });

  expect(created).toStrictEqual({ kind: 'unreadable-key-file' });
});
