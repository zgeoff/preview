import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { createTestPreviews } from '../test-utils/create-test-previews.ts';
import { seedPreview } from '../test-utils/seed-preview.ts';

test('it runs a command in a service of the stack', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const ran = await ctx.previews.run({
    previewID: seeded.id,
    service: 'db',
    argv: ['echo', 'two', 'ferns'],
  });

  expect({ ran, argv: ctx.machines.runs.at(-1)?.argv.slice(6) }).toStrictEqual({
    ran: {
      kind: 'ok',
      result: { exitCode: 0, stdout: 'two ferns\n', stderr: '', isTruncated: false },
    },
    argv: ['exec', '--no-TTY', 'db', 'echo', 'two', 'ferns'],
  });
});

test('it wakes a sleeping preview to run a command', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setState(seeded.machineName, 'asleep');

  const ran = await ctx.previews.run({ previewID: seeded.id, service: 'web', argv: ['false'] });

  expect({ ran, wake: ctx.machines.runs.at(-2)?.argv.slice(6) }).toMatchObject({
    ran: { kind: 'ok', result: { exitCode: 1 } },
    wake: ['up', '--detach', '--wait'],
  });
});

test('it keeps the first 1 MiB of each output', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setBehaviour((run) =>
    run.argv.includes('exec') ? { stdout: 'x'.repeat(1_048_600), stderr: 'short' } : undefined,
  );

  const ran = await ctx.previews.run({ previewID: seeded.id, service: 'web', argv: ['cat'] });

  invariant(ran.kind === 'ok');

  expect({
    length: ran.result.stdout.length,
    stderr: ran.result.stderr,
    isTruncated: ran.result.isTruncated,
  }).toStrictEqual({ length: 1_048_576, stderr: 'short', isTruncated: true });
});

test('it says that a command was interrupted after 10 minutes', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setBehaviour((run) => (run.argv.includes('exec') ? { hangs: true } : undefined));

  const running = ctx.previews.run({ previewID: seeded.id, service: 'web', argv: ['psql'] });

  await waitFor(() => {
    expect(ctx.machines.runs).toHaveLength(3);
  });

  ctx.clock.advance(10 * 60_000);

  const ran = await running;

  expect(ran).toStrictEqual({ kind: 'run-interrupted' });
});

test('it says that a command was interrupted when its connection drops', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setBehaviour((run) => (run.argv.includes('exec') ? { exitCode: null } : undefined));

  const ran = await ctx.previews.run({ previewID: seeded.id, service: 'web', argv: ['psql'] });

  expect(ran).toStrictEqual({ kind: 'run-interrupted' });
});

test('it names the services when the Compose file has no such service', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);
  const ran = await ctx.previews.run({ previewID: seeded.id, service: 'mail', argv: ['ls'] });

  expect(ran).toStrictEqual({ kind: 'service-not-found', services: ['web', 'db'] });
});

test('it says that a preview is not running when no deploy got past its build', async () => {
  const ctx = createTestPreviews();

  ctx.machines.setBehaviour((run) => (run.argv.includes('up') ? { exitCode: 1 } : undefined));

  const seeded = await seedPreview(ctx);
  const ran = await ctx.previews.run({ previewID: seeded.id, service: 'web', argv: ['ls'] });

  expect(ran).toStrictEqual({ kind: 'not-running' });
});

test('it says that a preview is busy during a deploy', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setBehaviour((run) => (run.argv.includes('up') ? { hangs: true } : undefined));

  await ctx.previews.redeploy({ previewID: seeded.id });

  await waitFor(() => {
    expect(ctx.machines.runs).toHaveLength(5);
  });

  const ran = await ctx.previews.run({ previewID: seeded.id, service: 'web', argv: ['ls'] });

  expect(ran).toStrictEqual({ kind: 'busy', status: 'building' });
});

test('it puts no preview to sleep in the middle of a command', async () => {
  const ctx = createTestPreviews({ idleAfterMs: 60_000 });

  const seeded = await seedPreview(ctx);

  ctx.machines.setBehaviour((run) => (run.argv.includes('exec') ? { hangs: true } : undefined));

  const running = ctx.previews.run({ previewID: seeded.id, service: 'web', argv: ['psql'] });

  await waitFor(() => {
    expect(ctx.machines.runs).toHaveLength(3);
  });

  ctx.clock.advance(5 * 60_000);

  await ctx.previews.sleepIdle();

  const read = await ctx.previews.read(seeded.id);

  ctx.clock.advance(10 * 60_000);

  await running;

  expect(read).toMatchObject({ preview: { status: 'ready' } });
});

test('it wakes a sleeping preview once for two commands at a time', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);
  const other = await seedPreview(ctx);

  ctx.machines.setState(seeded.machineName, 'asleep');

  const before = ctx.machines.runs.length;
  const release = ctx.machines.holdNextList();

  // the first command reads a sleeping machine, and the second overtakes it
  const commands = [
    ctx.previews.run({ previewID: seeded.id, service: 'web', argv: ['true'] }),
    ctx.previews.run({ previewID: seeded.id, service: 'web', argv: ['true'] }),
  ];

  // a whole command on another preview outlasts all the second one does while the first waits
  await ctx.previews.run({ previewID: other.id, service: 'web', argv: ['true'] });

  release();

  await Promise.all(commands);

  const wakes = ctx.machines.runs
    .slice(before)
    .filter((run) => run.name === seeded.machineName && run.argv.includes('up'));

  expect(wakes).toHaveLength(1);
});

test('it lets a preview sleep after a command that could not read its machine', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.failNextList();

  await expect(
    ctx.previews.run({ previewID: seeded.id, service: 'web', argv: ['true'] }),
  ).toReject();

  ctx.clock.advance(31 * 60_000);

  await ctx.previews.sleepIdle();

  const read = await ctx.previews.read(seeded.id);

  expect(read).toMatchObject({ preview: { status: 'asleep' } });
});

test('it logs an interrupted command without the text of its error', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setBehaviourOnce('exec', { throws: 'example command output' });

  await ctx.previews.run({ previewID: seeded.id, service: 'web', argv: ['true'] });

  expect(ctx.log.at(-1)).toBe(`command in ${seeded.id} was interrupted: Error`);
});

test('it refuses the call when the host does not name its machines within 60 seconds', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const before = ctx.machines.countLists();

  ctx.machines.holdNextList();

  const running = ctx.previews.run({ previewID: seeded.id, service: 'web', argv: ['true'] });

  await waitFor(() => {
    expect(ctx.machines.countLists()).toBe(before + 1);
  });

  ctx.clock.advance(60_000);

  const result = await running;

  expect(result).toStrictEqual({ kind: 'not-running' });
});

test('it applies changed secrets before it runs a command', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const restarted = ctx.createRestarted({ repos: [{ name: 'acme/greenhouse' }] });

  await restarted.run({ previewID: seeded.id, service: 'web', argv: ['true'] });

  const record = await ctx.store.read(seeded.id);

  expect({
    secrets: record?.secrets,
    commands: ctx.machines.runs.slice(2).map((run) => run.argv[6]),
  }).toStrictEqual({ secrets: [], commands: ['up', 'exec'] });
});

test('it refuses the call while the host does not confirm changed secrets', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const restarted = ctx.createRestarted({ repos: [{ name: 'acme/greenhouse' }] });

  ctx.machines.holdNextEnsure();

  const calling = restarted.run({ previewID: seeded.id, service: 'web', argv: ['true'] });

  await waitFor(() => {
    expect(ctx.machines.specs).toHaveLength(2);
  });

  ctx.clock.advance(60_000);

  const result = await calling;

  expect({ result, runs: ctx.machines.runs.length }).toStrictEqual({
    result: { kind: 'not-running' },
    runs: 2,
  });
});

test('it refuses the call whose wake of a sleeping preview failed', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setState(seeded.machineName, 'asleep');
  ctx.machines.setBehaviourOnce('up', { exitCode: 1 });

  const result = await ctx.previews.run({ previewID: seeded.id, service: 'web', argv: ['true'] });

  expect(result).toStrictEqual({ kind: 'not-running' });
});
