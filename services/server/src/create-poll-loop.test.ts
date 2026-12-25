import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import type { ListedPreview } from './collect-unread-repos.ts';
import { createPollLoop } from './create-poll-loop.ts';

function setupTest() {
  const clock = createFakeClock();
  const read: string[] = [];
  const log: string[] = [];
  const repos = { names: ['acme/kiln', 'acme/urn'], isFailing: false };
  const previews: ListedPreview[] = [];

  // a read stays in flight until this settles
  const reads = { done: Promise.resolve() };

  // a list of the previews stays in flight until this settles
  const lists = { count: 0, done: Promise.resolve() };

  const startLoop = () => {
    const loop = createPollLoop({
      previews: {
        syncPullRequests: (repo) => {
          read.push(repo);

          return reads.done;
        },
        list: async () => {
          lists.count += 1;

          await lists.done;

          return previews;
        },
      },
      codeHost: {
        listRepos: () =>
          repos.isFailing ? Promise.reject(new Error('no answer')) : Promise.resolve(repos.names),
      },
      clock,
      log: (message) => {
        log.push(message);
      },
      everyMs: 60_000,
    });

    onTestFinished(() => loop.stop());

    return loop;
  };

  return { clock, read, log, repos, previews, reads, lists, startLoop };
}

test('it spreads the reads of the repos over the interval', async () => {
  const ctx = setupTest();

  ctx.startLoop();

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  const atStart = [...ctx.read];

  ctx.clock.advance(30_000);

  await waitFor(() => {
    expect(ctx.read).toHaveLength(2);
  });

  expect({ atStart, later: ctx.read }).toStrictEqual({
    atStart: ['acme/kiln'],
    later: ['acme/kiln', 'acme/urn'],
  });
});

test('it goes on with the last list when the list of repos fails', async () => {
  const ctx = setupTest();

  ctx.startLoop();

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  ctx.repos.isFailing = true;

  ctx.clock.advance(30_000);

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  ctx.clock.advance(30_000);

  await waitFor(() => {
    expect(ctx.read).toStrictEqual(['acme/kiln', 'acme/urn', 'acme/kiln']);
  });

  expect(ctx.log).toStrictEqual(['could not list the repos: Error']);
});

test('it stops only after a read in flight ends, however long it takes', async () => {
  const ctx = setupTest();
  const read = Promise.withResolvers<void>();

  ctx.reads.done = read.promise;

  const loop = ctx.startLoop();

  await waitFor(() => {
    expect(ctx.read).toHaveLength(1);
  });

  const stopping = { isStopped: false };

  const stopped = (async () => {
    await loop.stop();

    stopping.isStopped = true;
  })();

  ctx.clock.advance(60_000);

  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

  const beforeEnd = stopping.isStopped;

  read.resolve();

  await stopped;

  expect({ beforeEnd, after: stopping.isStopped }).toStrictEqual({ beforeEnd: false, after: true });
});

test('it says how to end the pull request previews of a repo that the list dropped', async () => {
  const ctx = setupTest();

  ctx.previews.push({
    previewID: 'pv_k3f9x2',
    repo: 'acme/gone',
    source: { kind: 'pull-request', number: 4 },
  });

  ctx.startLoop();

  await waitFor(() => {
    expect(ctx.log).toStrictEqual([
      "the App no longer reaches acme/gone, so these previews won't end when their pull requests close: pv_k3f9x2. Give the App the repo again, or end each with `stickybeak end <preview ID>`",
    ]);
  });
});

test('it reads every repo while one list of the previews never ends', async () => {
  const ctx = setupTest();
  const list = Promise.withResolvers<void>();

  // the stop of the loop waits for the list, up to a limit on a clock that no longer moves
  onTestFinished(() => {
    list.resolve();
  });

  ctx.lists.done = list.promise;

  ctx.startLoop();

  await waitFor(() => {
    expect(ctx.read).toHaveLength(1);
  });

  ctx.clock.advance(30_000);

  await waitFor(() => {
    expect(ctx.read).toHaveLength(2);
  });

  ctx.clock.advance(30_000);

  await waitFor(() => {
    expect(ctx.read).toHaveLength(3);
  });

  expect({ read: ctx.read, lists: ctx.lists.count }).toStrictEqual({
    read: ['acme/kiln', 'acme/urn', 'acme/kiln'],
    lists: 1,
  });
});

test('it stops within 10 seconds while a list of the previews never ends', async () => {
  const ctx = setupTest();
  const list = Promise.withResolvers<void>();

  onTestFinished(() => {
    list.resolve();
  });

  ctx.lists.done = list.promise;

  const loop = ctx.startLoop();

  await waitFor(() => {
    expect(ctx.lists.count).toBe(1);
  });

  const stopped = loop.stop();

  ctx.clock.advance(10_000);

  await stopped;

  expect(ctx.log).toStrictEqual([]);
});
