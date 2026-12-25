import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { createPollLoop } from './create-poll-loop.ts';

function setupTest() {
  const clock = createFakeClock();
  const read: string[] = [];
  const log: string[] = [];
  const repos = { names: ['acme/kiln', 'acme/urn'], isFailing: false };

  const startLoop = () => {
    const loop = createPollLoop({
      previews: {
        syncPullRequests: (repo) => {
          read.push(repo);

          return Promise.resolve();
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

  return { clock, read, log, repos, startLoop };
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
