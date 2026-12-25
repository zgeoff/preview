import { expect, test } from 'bun:test';
import { toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { runClockUntil } from '@zgeoff/testing/clock';
import { createTestPreviews } from '../test-utils/create-test-previews.ts';
import { seedPreview } from '../test-utils/seed-preview.ts';

test('it ends each preview whose repo the config no longer allows', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const restarted = ctx.createRestarted({ repos: [] });

  await restarted.recover();

  const read = await restarted.read(seeded.id);
  const machines = await ctx.machines.list();

  expect({ read, machines }).toMatchObject({
    read: { preview: { status: 'ended' } },
    machines: [],
  });
});

test('it applies changed secrets to the machine and puts it to sleep', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const restarted = ctx.createRestarted({ repos: [{ name: 'acme/greenhouse' }] });

  await restarted.recover();

  const read = await restarted.read(seeded.id);
  const record = await ctx.store.read(seeded.id);

  expect({ read, secrets: record?.secrets, spec: ctx.machines.specs.at(-1) }).toMatchObject({
    read: { preview: { status: 'asleep' } },
    secrets: ['mail'],
    spec: { secrets: [] },
  });
});

test('it records the new list of secrets once an open brings the stack up with it', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const restarted = ctx.createRestarted({ repos: [{ name: 'acme/greenhouse' }] });

  await restarted.recover();
  await restarted.open(seeded.id);

  const record = await ctx.store.read(seeded.id);

  expect(record?.secrets).toStrictEqual([]);
});

test('it lets no command reach the stack while its `up` with a removed secret fails', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setBehaviour((run) => (run.argv.includes('up') ? { exitCode: 1 } : undefined));

  const restarted = ctx.createRestarted({ repos: [{ name: 'acme/greenhouse' }] });

  await restarted.recover();
  await restarted.open(seeded.id);

  const ran = await restarted.run({ previewID: seeded.id, service: 'web', argv: ['env'] });

  const logs = await restarted.readLogs({
    previewID: seeded.id,
    source: { kind: 'service', service: 'web' },
  });

  const record = await ctx.store.read(seeded.id);

  expect({
    ran,
    logs,
    secrets: record?.secrets,
    reached: ctx.machines.runs.some(
      (run) => run.argv.includes('exec') || run.argv.includes('logs'),
    ),
  }).toStrictEqual({
    ran: { kind: 'not-running' },
    logs: { kind: 'not-running' },
    secrets: ['mail'],
    reached: false,
  });
});

test('it leaves a machine alone on a later pass once the host has its new secrets', async () => {
  const ctx = createTestPreviews();

  await seedPreview(ctx);

  const restarted = ctx.createRestarted({ repos: [{ name: 'acme/greenhouse' }] });

  await restarted.recover();
  await restarted.applyChangedSecrets();

  expect(ctx.machines.specs).toHaveLength(2);
});

test('it leaves a preview with unchanged secrets as it is', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const restarted = ctx.createRestarted();

  await restarted.recover();

  const read = await restarted.read(seeded.id);

  expect({ read, ensures: ctx.machines.specs.length }).toMatchObject({
    read: { preview: { status: 'ready' } },
    ensures: 1,
  });
});

test('it asks again when the host did not say whether it changed the secrets', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setUnknownEnsures(1);

  const restarted = ctx.createRestarted({ repos: [{ name: 'acme/greenhouse' }] });
  const recovery = restarted.recover();

  // the second ask waits a second on the clock
  await runClockUntil(ctx.clock, () => ctx.machines.specs.length === 3, { maxMs: 60_000 });
  await recovery;

  const record = await ctx.store.read(seeded.id);

  expect({ secrets: record?.secrets, ensures: ctx.machines.specs.length }).toStrictEqual({
    secrets: ['mail'],
    ensures: 3,
  });
});

test('it changes the secrets on a later pass after the machine refused to sleep', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setSleepRefusal(true);

  const restarted = ctx.createRestarted({ repos: [{ name: 'acme/greenhouse' }] });

  await restarted.recover();

  ctx.machines.setSleepRefusal(false);

  await restarted.applyChangedSecrets();

  const read = await restarted.read(seeded.id);

  expect({ read, ensures: ctx.machines.specs.length }).toMatchObject({
    read: { preview: { status: 'asleep' } },
    ensures: 3,
  });
});

test('it changes the secrets of a preview whose deploy was interrupted twice', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  await ctx.store.update(seeded.id, {
    work: {
      commit: seeded.commit,
      step: 'build',
      phase: 'building',
      isInterrupted: true,
      queuedAtMs: ctx.clock.now(),
    },
  });

  const restarted = ctx.createRestarted({ repos: [{ name: 'acme/greenhouse' }] });

  await restarted.recover();

  expect(ctx.machines.specs.at(-1)).toMatchObject({ secrets: [] });
});

test('it removes a machine that never built when its secrets change', async () => {
  const ctx = createTestPreviews();

  ctx.machines.setBehaviour((run) => (run.argv[0] === 'sh' ? { exitCode: 1 } : undefined));

  await seedPreview(ctx);

  const restarted = ctx.createRestarted({ repos: [{ name: 'acme/greenhouse' }] });

  await restarted.recover();

  const machines = await ctx.machines.list();

  expect(machines).toStrictEqual([]);
});

test('it keeps the old list and sleeps the machine when a deploy with a removed secret fails', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const restarted = ctx.createRestarted({ repos: [{ name: 'acme/greenhouse' }] });

  ctx.machines.setBehaviour((run) => (run.argv.includes('up') ? { exitCode: 1 } : undefined));

  await restarted.redeploy({ previewID: seeded.id });
  await restarted.wait(seeded.id);

  const record = await ctx.store.read(seeded.id);
  const machines = await ctx.machines.list();

  expect({ secrets: record?.secrets, machines }).toMatchObject({
    secrets: ['mail'],
    machines: [{ state: 'asleep' }],
  });
});

test('it sleeps the machine when a wake with a removed secret fails', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const restarted = ctx.createRestarted({ repos: [{ name: 'acme/greenhouse' }] });

  await restarted.recover();

  ctx.machines.setBehaviour((run) => (run.argv.includes('up') ? { exitCode: 1 } : undefined));

  await restarted.open(seeded.id);

  const machines = await ctx.machines.list();

  expect(machines).toMatchObject([{ state: 'asleep' }]);
});

test('it says so when the machine of a failed wake with a removed secret will not sleep', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const restarted = ctx.createRestarted({ repos: [{ name: 'acme/greenhouse' }] });

  await restarted.recover();

  ctx.machines.setBehaviour((run) => (run.argv.includes('up') ? { exitCode: 1 } : undefined));
  ctx.machines.setSleepRefusal(true);

  await restarted.open(seeded.id);

  expect(ctx.log).toContain('could not sleep greenhouse-p00001: the machine is busy');
});

test('it sleeps the machine of a failed deploy with a removed secret though the store rejects the failure', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const restarted = ctx.createRestarted({ repos: [{ name: 'acme/greenhouse' }] });

  // the failure is the first thing written after the `up`
  ctx.machines.setBehaviour((run) => {
    const isUp = run.argv.includes('up');

    if (isUp) {
      ctx.store.failUpdates();
    }

    return isUp ? { exitCode: 1 } : undefined;
  });

  await restarted.redeploy({ previewID: seeded.id });

  await waitFor(() => {
    expect(ctx.log).toContainEqual(expect.stringMatching(/^deploy pv_p00001 failed/u));
  });

  const machines = await ctx.machines.list();

  expect(machines).toMatchObject([{ state: 'asleep' }]);
});

test('it sleeps the machine of a failed wake with a removed secret though the store rejects the failure', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const restarted = ctx.createRestarted({ repos: [{ name: 'acme/greenhouse' }] });

  await restarted.recover();

  ctx.machines.setBehaviour((run) => {
    const isUp = run.argv.includes('up');

    if (isUp) {
      ctx.store.failUpdates();
    }

    return isUp ? { exitCode: 1 } : undefined;
  });

  await toSettledResult(restarted.open(seeded.id));

  const machines = await ctx.machines.list();

  expect(machines).toMatchObject([{ state: 'asleep' }]);
});

test('it sleeps the machine on a later pass when a failed wake could neither sleep it nor save the failure', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const restarted = ctx.createRestarted({ repos: [{ name: 'acme/greenhouse' }] });

  await restarted.recover();

  ctx.machines.setSleepRefusal(true);

  ctx.machines.setBehaviour((run) => {
    const isUp = run.argv.includes('up');

    if (isUp) {
      ctx.store.failUpdates();
    }

    return isUp ? { exitCode: 1 } : undefined;
  });

  await toSettledResult(restarted.open(seeded.id));

  ctx.machines.setSleepRefusal(false);

  await restarted.applyChangedSecrets();

  const machines = await ctx.machines.list();

  expect(machines).toMatchObject([{ state: 'asleep' }]);
});
