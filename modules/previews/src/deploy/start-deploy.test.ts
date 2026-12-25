import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { runClockUntil } from '@zgeoff/testing/clock';
import { createTestPreviews, testStartMs } from '../test-utils/create-test-previews.ts';
import type { TestPreviews } from '../test-utils/create-test-previews.ts';
import { seedCreatedPreview } from '../test-utils/seed-created-preview.ts';
import { composeText, seedPreview } from '../test-utils/seed-preview.ts';

test('it deploys the commit in the order the design gives', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);
  const read = await ctx.previews.read(seeded.id);

  expect({
    read,
    commands: ctx.machines.runs.map((run) => [...run.argv.slice(0, 1), ...run.argv.slice(6)]),
    env: ctx.machines.runs[1]?.env,
    spec: ctx.machines.specs[0],
    probed: ctx.probed,
  }).toStrictEqual({
    read: {
      kind: 'ok',
      preview: expect.objectContaining({
        status: 'ready',
        commit: seeded.commit,
        deployedCommit: seeded.commit,
        url: 'https://greenhouse-p00001.machines.test',
        failure: null,
      }),
    },
    commands: [['sh'], ['docker', 'up', '--detach', '--build', '--wait']],
    env: {
      PREVIEW_URL: 'https://greenhouse-p00001.machines.test',
      PREVIEW_COMMIT: seeded.commit,
    },
    spec: { name: 'greenhouse-p00001', port: 8080, secrets: ['mail'] },
    probed: ['https://greenhouse-p00001.machines.test/health'],
  });
});

test('it takes the last stack down before it replaces the source', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  await ctx.previews.redeploy({ previewID: seeded.id });
  await ctx.previews.wait(seeded.id);

  expect(ctx.machines.runs[2]?.argv.slice(6)).toStrictEqual([
    'down',
    '--volumes',
    '--remove-orphans',
  ]);
});

test.each([
  ['an unknown x-preview key', 'x-preview: { colour: green }\nservices: {}', 'x-preview.colour'],
  ['a port out of range', 'x-preview: { port: 70000 }\nservices: {}', 'x-preview.port'],
  ['a relative health path', 'x-preview: { health: ready }\nservices: {}', 'x-preview.health'],
  ['no services', 'x-preview: {}', 'services'],
])('it fails a deploy of %s before a machine starts', async (_label, text, named) => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx, text);
  const read = await ctx.previews.read(seeded.id);

  expect({ read, specs: ctx.machines.specs }).toStrictEqual({
    read: {
      kind: 'ok',
      preview: expect.objectContaining({
        status: 'failed',
        failure: { step: 'read-compose', message: expect.stringContaining(named) },
      }),
    },
    specs: [],
  });
});

test('it fails at build when the build exits with an error, and keeps its output', async () => {
  const ctx = createTestPreviews();

  ctx.machines.setBehaviour((run) =>
    run.argv.includes('up') ? { stdout: 'step 1\nboom\n', exitCode: 1 } : undefined,
  );

  const seeded = await seedPreview(ctx);
  const read = await ctx.previews.read(seeded.id);
  const lines = await ctx.store.readBuildLog(seeded.id);

  expect({ read, lines: lines.map((line) => line.text) }).toStrictEqual({
    read: {
      kind: 'ok',
      preview: expect.objectContaining({
        status: 'failed',
        failure: { step: 'build', message: 'docker compose up failed, with exit code 1.' },
      }),
    },
    lines: ['step 1', 'boom'],
  });
});

test('it fails at build after 15 minutes', async () => {
  const ctx = createTestPreviews();

  ctx.machines.setBehaviour((run) => (run.argv.includes('up') ? { hangs: true } : undefined));

  const created = await seedCreatedPreview(ctx);

  await runClockUntil(ctx.clock, () => ctx.log.includes(`deploy of ${created} finished: failed`), {
    maxMs: 16 * 60_000,
  });

  const record = await ctx.store.read(created);

  expect(record?.failure).toStrictEqual({
    commit: expect.any(String),
    step: 'build',
    message: 'The build ran for 15 minutes.',
  });
});

test('it fails at health when the app does not answer within 2 minutes', async () => {
  const ctx = createTestPreviews();

  ctx.setAppStatus(503);

  const created = await seedCreatedPreview(ctx);

  await runClockUntil(ctx.clock, () => ctx.log.includes(`deploy of ${created} finished: failed`), {
    maxMs: 3 * 60_000,
  });

  const record = await ctx.store.read(created);

  expect(record?.failure).toStrictEqual({
    commit: expect.any(String),
    step: 'health',
    message: expect.stringContaining('0.0.0.0'),
  });
});

test('it takes a redirect from the health path as healthy', async () => {
  const ctx = createTestPreviews();

  ctx.setAppStatus(302);

  const seeded = await seedPreview(ctx);
  const read = await ctx.previews.read(seeded.id);

  expect(read).toMatchObject({ preview: { status: 'ready' } });
});

test('it sends the health request to the machine even for a protocol-relative path', async () => {
  const ctx = createTestPreviews();

  await seedPreview(ctx, 'x-preview: { health: //example.com/up }\nservices: {}');

  expect(ctx.probed).toStrictEqual(['https://greenhouse-p00001.machines.test//example.com/up']);
});

test('it fails at once when the host has no disk', async () => {
  const ctx = createTestPreviews();

  ctx.machines.setDiskFull(true);

  const seeded = await seedPreview(ctx);
  const record = await ctx.store.read(seeded.id);

  expect(record?.failure).toStrictEqual({
    commit: seeded.commit,
    step: 'start-machine',
    message: expect.stringContaining('disk'),
  });
});

test('it stays queued with no room, and fails at start-machine after 15 minutes', async () => {
  const ctx = createTestPreviews();

  ctx.machines.setMaxAwake(0);

  const created = await seedCreatedPreview(ctx);

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBeGreaterThan(0);
  });

  const queued = await ctx.previews.read(created);

  await runClockUntil(ctx.clock, () => ctx.log.includes(`deploy of ${created} finished: failed`), {
    maxMs: 16 * 60_000,
  });

  const failed = await ctx.previews.read(created);

  expect({ queued, failed }).toMatchObject({
    queued: { preview: { status: 'queued' } },
    failed: { preview: { status: 'failed', failure: { step: 'start-machine' } } },
  });
});

test('it asks the host again when it does not know whether it made a machine', async () => {
  const ctx = createTestPreviews();

  ctx.machines.setUnknownEnsures(2);

  const created = await seedCreatedPreview(ctx);

  await runClockUntil(ctx.clock, () => ctx.log.includes(`deploy of ${created} finished: ok`), {
    maxMs: 60_000,
  });

  expect(ctx.machines.specs).toHaveLength(3);
});

test('it puts the least recently used idle preview to sleep to make room', async () => {
  const ctx = createTestPreviews();

  const older = await seedPreview(ctx);

  ctx.clock.advance(60_000);

  const newer = await seedPreview(ctx);

  ctx.clock.advance(6 * 60_000);
  ctx.machines.setMaxAwake(2);

  await seedPreview(ctx);

  const machines = await ctx.machines.list();

  expect(machines.map((machine) => [machine.name, machine.state])).toStrictEqual([
    [older.machineName, 'asleep'],
    [newer.machineName, 'awake'],
    ['greenhouse-p00003', 'awake'],
  ]);
});

test('it puts no preview to sleep that was used in the last 5 minutes', async () => {
  const ctx = createTestPreviews();

  const first = await seedPreview(ctx);

  ctx.clock.advance(4 * 60_000);
  ctx.machines.setMaxAwake(1);

  const created = await seedCreatedPreview(ctx);

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBeGreaterThan(0);
  });

  const read = await ctx.previews.read(created);
  const machines = await ctx.machines.list();

  expect({ read, machines }).toMatchObject({
    read: { preview: { status: 'queued' } },
    machines: [{ name: first.machineName, state: 'awake' }],
  });
});

test('it leaves a preview waiting when its commit moved during the deploy', async () => {
  const ctx = createTestPreviews();

  ctx.setAppStatus(null);

  const created = await seedCreatedPreview(ctx);

  await waitFor(() => {
    expect(ctx.probed).not.toBeEmpty();
  });

  await ctx.store.update(created, { commit: 'f'.repeat(40) });

  ctx.setAppStatus(200);

  await runClockUntil(ctx.clock, () => ctx.log.includes(`deploy of ${created} finished: ok`), {
    maxMs: 60_000,
  });

  const read = await ctx.previews.read(created);

  expect(read).toMatchObject({ preview: { status: 'waiting' } });
});

test('it stops the deploy and deletes the machine when the preview ends during it', async () => {
  const ctx = createTestPreviews();

  ctx.machines.setBehaviour((run) => (run.argv.includes('up') ? { hangs: true } : undefined));

  const created = await seedCreatedPreview(ctx);

  await waitFor(() => {
    expect(ctx.machines.runs).toHaveLength(2);
  });

  await ctx.previews.end(created);
  await ctx.previews.stop();

  const read = await ctx.previews.read(created);
  const machines = await ctx.machines.list();

  expect({ read, machines }).toMatchObject({
    read: { preview: { status: 'ended', failure: null } },
    machines: [],
  });
});

test.each<[string, (ctx: TestPreviews) => void]>([
  [
    'read-compose',
    (ctx) => {
      ctx.codeHost.failNextRead();
    },
  ],
  [
    'start-machine',
    (ctx) => {
      ctx.machines.failNextEnsure();
    },
  ],
  [
    'send-source',
    (ctx) => {
      ctx.machines.setBehaviourOnce('sh', { throws: 'the connection dropped' });
    },
  ],
  [
    'build',
    (ctx) => {
      ctx.machines.setBehaviourOnce('up', { exitCode: null });
    },
  ],
])('it runs a deploy once more when its connection drops at %s', async (step, breakDeploy) => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  breakDeploy(ctx);

  await ctx.previews.redeploy({ previewID: seeded.id });
  await ctx.previews.wait(seeded.id);

  const read = await ctx.previews.read(seeded.id);

  expect({ read, log: ctx.log }).toMatchObject({
    read: { preview: { status: 'ready' } },
    log: expect.arrayContaining([
      `deploy of ${seeded.id} was interrupted at ${step}, and runs once more`,
    ]),
  });
});

test('it fails a deploy that is interrupted a second time', async () => {
  const ctx = createTestPreviews();

  ctx.machines.setBehaviour((run) => (run.argv.includes('up') ? { exitCode: null } : undefined));

  const seeded = await seedPreview(ctx);
  const record = await ctx.store.read(seeded.id);

  expect({ failure: record?.failure, runs: ctx.machines.runs.length }).toStrictEqual({
    failure: { commit: seeded.commit, step: 'build', message: expect.stringContaining('cut off') },
    runs: 5,
  });
});

test.each<[string, (ctx: TestPreviews) => void]>([
  [
    'read-compose',
    (ctx) => {
      ctx.codeHost.holdNextRead();
    },
  ],
  [
    'start-machine',
    (ctx) => {
      ctx.machines.holdNextEnsure();
    },
  ],
  [
    'send-source',
    (ctx) => {
      ctx.machines.setBehaviourOnce('sh', { hangs: true });
    },
  ],
  [
    'build',
    (ctx) => {
      ctx.machines.setBehaviourOnce('up', { hangs: true });
    },
  ],
  [
    'health',
    (ctx) => {
      ctx.setAppStatus('hang');
    },
  ],
])('it runs a deploy once more after the service dies at %s', async (step, breakDeploy) => {
  const ctx = createTestPreviews();

  ctx.codeHost.addCommit({
    repo: 'acme/greenhouse',
    ref: 'main',
    files: { 'preview/compose.yaml': composeText },
  });

  await ctx.previews.create({ repo: 'acme/greenhouse', ref: 'main' });
  await ctx.previews.wait('pv_p00001');

  breakDeploy(ctx);

  await ctx.previews.redeploy({ previewID: 'pv_p00001' });

  await waitFor(async () => {
    const record = await ctx.store.read('pv_p00001');

    expect(record?.work).toMatchObject({ step });
  });

  ctx.setAppStatus(200);

  const restarted = ctx.createRestarted();

  await restarted.recover();
  await restarted.wait('pv_p00001');

  const read = await restarted.read('pv_p00001');

  expect(read).toMatchObject({ preview: { status: 'ready' } });
});

test('it fails a deploy whose service dies twice', async () => {
  const ctx = createTestPreviews();

  ctx.machines.setBehaviour((run) => (run.argv.includes('up') ? { hangs: true } : undefined));

  const created = await seedCreatedPreview(ctx);

  await waitFor(() => {
    expect(ctx.machines.runs).toHaveLength(2);
  });

  await ctx.createRestarted().recover();

  await waitFor(() => {
    expect(ctx.machines.runs).toHaveLength(5);
  });

  await ctx.createRestarted().recover();

  const read = await ctx.previews.read(created);

  expect(read).toMatchObject({
    preview: {
      status: 'failed',
      failure: { step: 'build', message: 'The service stopped twice during this deploy.' },
    },
  });
});

test('it leaves a deploy for the next start when the service stops', async () => {
  const ctx = createTestPreviews();

  ctx.machines.setBehaviour((run) => (run.argv.includes('up') ? { hangs: true } : undefined));

  const created = await seedCreatedPreview(ctx);

  await waitFor(() => {
    expect(ctx.machines.runs).toHaveLength(2);
  });

  await ctx.previews.stop();

  const record = await ctx.store.read(created);

  expect(record).toMatchObject({ work: { step: 'build', isInterrupted: false }, failure: null });
});

test('it fails a deploy whose machine host never answers within the queue limit', async () => {
  const ctx = createTestPreviews();

  ctx.machines.holdNextEnsure();

  const created = await seedCreatedPreview(ctx);

  await waitFor(() => {
    expect(ctx.machines.specs).toHaveLength(1);
  });

  ctx.clock.advance(15 * 60_000);

  await ctx.previews.wait(created);

  const record = await ctx.store.read(created);

  expect(record).toMatchObject({ work: null, failure: { step: 'start-machine' } });
});

test('it asks the machine host for nothing once a slow read has used up the queue limit', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const release = ctx.codeHost.holdNextRead();

  await ctx.previews.redeploy({ previewID: seeded.id });

  await waitFor(() => {
    expect(ctx.codeHost.filesRead).toHaveLength(3);
  });

  ctx.clock.advance(15 * 60_000);

  release();

  await ctx.previews.wait(seeded.id);

  const record = await ctx.store.read(seeded.id);

  expect({ failure: record?.failure, ensures: ctx.machines.specs.length }).toStrictEqual({
    failure: {
      commit: seeded.commit,
      step: 'start-machine',
      message: 'The deploy had no machine after 15 minutes in the queue.',
    },
    ensures: 1,
  });
});

test('it stops while the machine host has not answered', async () => {
  const ctx = createTestPreviews();

  ctx.machines.holdNextEnsure();

  const created = await seedCreatedPreview(ctx);

  await waitFor(() => {
    expect(ctx.machines.specs).toHaveLength(1);
  });

  await ctx.previews.stop();

  const record = await ctx.store.read(created);

  expect(record).toMatchObject({ work: { step: 'start-machine' }, failure: null });
});

test('it gives the retry of a long deploy a full wait for a machine', async () => {
  const ctx = createTestPreviews();

  // the first attempt loses its connection 14 minutes in, and the retry stays at the machine host
  ctx.machines.setBehaviour((run) => {
    const isUp = run.argv.includes('up');

    if (isUp) {
      ctx.clock.advance(14 * 60_000);
      ctx.machines.holdNextEnsure();
    }

    return isUp ? { exitCode: null } : undefined;
  });

  const created = await seedCreatedPreview(ctx);

  await waitFor(() => {
    expect(ctx.machines.specs).toHaveLength(2);
  });

  const record = await ctx.store.read(created);

  expect(record?.work).toMatchObject({
    isInterrupted: true,
    queuedAtMs: testStartMs + 14 * 60_000,
  });
});

test('it takes down the last stack with the commit that brought it up', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.codeHost.addCommit({
    repo: 'acme/greenhouse',
    ref: 'main',
    files: { 'preview/compose.yaml': composeText },
  });

  await ctx.previews.redeploy({ previewID: seeded.id, ref: 'main' });
  await ctx.previews.wait(seeded.id);

  const down = ctx.machines.runs.find((run) => run.argv.includes('down'));

  expect(down?.env['PREVIEW_COMMIT']).toBe(seeded.commit);
});

test('it redeploys after a stop that left no source folder on the machine', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  let hasSource = true;

  // the unpack loses its connection after it removed the old folder, and Compose needs that folder
  ctx.machines.setBehaviour((run) => {
    if (run.argv[0] === 'sh') {
      const isCutOff = hasSource;

      hasSource = !isCutOff;

      return { exitCode: isCutOff ? null : 0 };
    }

    return run.argv.includes('down') && !hasSource ? { exitCode: 1 } : undefined;
  });

  await ctx.previews.redeploy({ previewID: seeded.id });
  await ctx.previews.wait(seeded.id);

  const read = await ctx.previews.read(seeded.id);

  expect(read).toMatchObject({ preview: { status: 'ready' } });
});
