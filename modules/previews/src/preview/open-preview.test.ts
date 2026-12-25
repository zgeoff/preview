import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { runClockUntil } from '@zgeoff/testing/clock';
import { createTestPreviews } from '../test-utils/create-test-previews.ts';
import { seedPreview } from '../test-utils/seed-preview.ts';

test('it changes nothing when the app answers and runs the commit', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);
  const opened = await ctx.previews.open(seeded.id);

  expect({ opened, runs: ctx.machines.runs.length }).toMatchObject({
    opened: { preview: { status: 'ready' } },
    runs: 2,
  });
});

test('it wakes a sleeping preview and keeps its volumes', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setState(seeded.machineName, 'asleep');

  const asleep = await ctx.previews.read(seeded.id);
  const opened = await ctx.previews.open(seeded.id);

  expect({
    asleep,
    opened,
    commands: ctx.machines.runs.slice(2).map((run) => run.argv.slice(6)),
  }).toMatchObject({
    asleep: { preview: { status: 'asleep' } },
    opened: { preview: { status: 'ready' } },
    commands: [['up', '--detach', '--wait']],
  });
});

test('it wakes an awake preview whose app does not answer', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.setAppStatus(null);

  const opened = ctx.previews.open(seeded.id);

  await waitFor(() => {
    expect(ctx.machines.runs).toHaveLength(3);
  });

  ctx.setAppStatus(200);

  await runClockUntil(ctx.clock, () => ctx.probed.length >= 4, { maxMs: 60_000 });

  const read = await opened;

  expect(read).toMatchObject({ preview: { status: 'ready' } });
});

test('it fails at wake when the app is not healthy after 60 seconds', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setState(seeded.machineName, 'asleep');
  ctx.setAppStatus(500);

  const opened = ctx.previews.open(seeded.id);

  await runClockUntil(ctx.clock, () => ctx.probed.length > 55, { maxMs: 120_000 });

  ctx.clock.advance(60_000);

  const read = await opened;

  expect(read).toMatchObject({
    preview: { status: 'failed', failure: { step: 'wake' } },
  });
});

test('it wakes again, without a deploy, on the open after a failed wake', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setState(seeded.machineName, 'asleep');
  ctx.machines.setBehaviour((run) => (run.argv.includes('up') ? { exitCode: 1 } : undefined));

  await ctx.previews.open(seeded.id);

  ctx.machines.setBehaviour(() => ({}));

  const retried = await ctx.previews.open(seeded.id);

  expect({ retried, last: ctx.machines.runs.at(-1)?.argv.slice(6) }).toMatchObject({
    retried: { preview: { status: 'ready' } },
    last: ['up', '--detach', '--wait'],
  });
});

test('it applies changed secrets to a running stack before it answers', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const restarted = ctx.createRestarted({ repos: [{ name: 'acme/greenhouse' }] });

  const opened = await restarted.open(seeded.id);
  const record = await ctx.store.read(seeded.id);

  expect({
    opened,
    secrets: record?.secrets,
    spec: ctx.machines.specs.at(-1),
    last: ctx.machines.runs.at(-1)?.argv.slice(6),
  }).toMatchObject({
    opened: { preview: { status: 'ready' } },
    secrets: [],
    spec: { secrets: [] },
    last: ['up', '--detach', '--wait'],
  });
});

test('it fails at wake when the host does not confirm changed secrets', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const restarted = ctx.createRestarted({ repos: [{ name: 'acme/greenhouse' }] });

  ctx.machines.holdNextEnsure();

  const opening = restarted.open(seeded.id);

  await waitFor(() => {
    expect(ctx.machines.specs).toHaveLength(2);
  });

  ctx.clock.advance(60_000);

  const opened = await opening;
  const record = await ctx.store.read(seeded.id);

  expect({ opened, secrets: record?.secrets }).toMatchObject({
    opened: { preview: { status: 'failed', failure: { step: 'wake' } } },
    secrets: ['mail'],
  });
});

test('it says that there is no room when a wake finds none', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setState(seeded.machineName, 'asleep');
  ctx.machines.setMaxAwake(0);

  const opened = await ctx.previews.open(seeded.id);

  expect(opened).toStrictEqual({ kind: 'machine-no-room' });
});

test('it joins a deploy in progress and starts nothing', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setBehaviour((run) => (run.argv.includes('up') ? { hangs: true } : undefined));

  await ctx.previews.redeploy({ previewID: seeded.id });

  await waitFor(() => {
    expect(ctx.machines.runs).toHaveLength(5);
  });

  const opened = await ctx.previews.open(seeded.id);

  expect({ opened, runs: ctx.machines.runs.length }).toMatchObject({
    opened: { preview: { status: 'building' } },
    runs: 5,
  });
});

test('it deploys again when the machine is gone', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  await ctx.machines.remove(seeded.machineName);
  await ctx.previews.open(seeded.id);
  await ctx.previews.wait(seeded.id);

  const read = await ctx.previews.read(seeded.id);

  expect(read).toMatchObject({ preview: { status: 'ready' } });
});

test('it says that an ended preview has ended', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  await ctx.previews.end(seeded.id);

  const opened = await ctx.previews.open(seeded.id);

  expect(opened).toStrictEqual({ kind: 'preview-ended' });
});
