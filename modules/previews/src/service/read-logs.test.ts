import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { createTestPreviews } from '../test-utils/create-test-previews.ts';
import { composeText, seedPreview } from '../test-utils/seed-preview.ts';
import type { PreviewError } from '../types.ts';

test("it reads one service's log with its times", async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setBehaviour((run) =>
    run.argv.includes('logs')
      ? { stdout: '2026-01-05T08:59:00.5Z listening\nno time here\n' }
      : undefined,
  );

  const logs = await ctx.previews.readLogs({
    previewID: seeded.id,
    source: { kind: 'service', service: 'web' },
    tail: 50,
  });

  invariant(logs.kind === 'ok');

  const lines = await Array.fromAsync(logs.lines);

  expect({ lines, argv: ctx.machines.runs.at(-1)?.argv.slice(6) }).toStrictEqual({
    lines: [
      { at: '2026-01-05T08:59:00.5Z', text: 'listening' },
      { at: '2026-01-05T09:00:00.000Z', text: 'no time here' },
    ],
    argv: ['logs', '--no-color', '--no-log-prefix', '--timestamps', '--tail', '50', 'web'],
  });
});

test('it follows the build log until the deploy ends', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.setAppStatus(null);

  ctx.machines.setBehaviour((run) =>
    run.argv.includes('up') ? { stdout: 'step 1\nstep 2\n' } : undefined,
  );

  await ctx.previews.redeploy({ previewID: seeded.id });

  await waitFor(() => {
    expect(ctx.machines.runs).toHaveLength(5);
  });

  const logs = await ctx.previews.readLogs({
    previewID: seeded.id,
    source: { kind: 'build' },
    follow: true,
  });

  invariant(logs.kind === 'ok');

  const lines = Array.fromAsync(logs.lines);

  await ctx.previews.end(seeded.id);

  const read = await lines;

  expect(read.map((line) => line.text)).toStrictEqual(['step 1', 'step 2']);
});

test('it starts the build log from the last lines asked for', async () => {
  const ctx = createTestPreviews();

  ctx.machines.setBehaviour((run) =>
    run.argv.includes('up') ? { stdout: 'one\ntwo\nthree\n' } : undefined,
  );

  const seeded = await seedPreview(ctx);

  const logs = await ctx.previews.readLogs({
    previewID: seeded.id,
    source: { kind: 'build' },
    tail: 2,
  });

  invariant(logs.kind === 'ok');

  const lines = await Array.fromAsync(logs.lines);

  expect(lines.map((line) => line.text)).toStrictEqual(['two', 'three']);
});

test('it ends a followed service log when the preview ends', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setBehaviour((run) =>
    run.argv.includes('logs') ? { stdout: 'up\n', hangs: true } : undefined,
  );

  const logs = await ctx.previews.readLogs({
    previewID: seeded.id,
    source: { kind: 'service', service: 'web' },
    follow: true,
  });

  invariant(logs.kind === 'ok');

  const lines = Array.fromAsync(logs.lines);

  await waitFor(() => {
    expect(ctx.machines.runs).toHaveLength(3);
  });

  await ctx.previews.end(seeded.id);

  const read = await lines;

  expect(read.map((line) => line.text)).toStrictEqual(['up']);
});

test.each<[string, string, string, PreviewError]>([
  ['an unknown preview', 'pv_none00', 'web', { kind: 'preview-not-found' }],
  [
    'a service the file lacks',
    'pv_p00001',
    'mail',
    { kind: 'service-not-found', services: ['web', 'db'] },
  ],
])('it refuses the log of %s', async (_label, previewID, service, refusal) => {
  const ctx = createTestPreviews();

  await seedPreview(ctx);

  const logs = await ctx.previews.readLogs({ previewID, source: { kind: 'service', service } });

  expect(logs).toStrictEqual(refusal);
});

test("it refuses a service's log of an ended preview", async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  await ctx.previews.end(seeded.id);

  const logs = await ctx.previews.readLogs({
    previewID: seeded.id,
    source: { kind: 'service', service: 'web' },
  });

  expect(logs).toStrictEqual({ kind: 'preview-ended' });
});

test('it lets a preview sleep after a service log that nobody read', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const logs = await ctx.previews.readLogs({
    previewID: seeded.id,
    source: { kind: 'service', service: 'web' },
  });

  invariant(logs.kind === 'ok');

  await logs.lines[Symbol.asyncIterator]().return?.();

  ctx.clock.advance(31 * 60_000);

  await ctx.previews.sleepIdle();

  const read = await ctx.previews.read(seeded.id);

  expect(read).toMatchObject({ preview: { status: 'asleep' } });
});

test('it ends a followed service log when the host puts the machine to sleep', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setBehaviour((run) =>
    run.argv.includes('logs') ? { stdout: 'listening\n', hangs: true } : undefined,
  );

  const logs = await ctx.previews.readLogs({
    previewID: seeded.id,
    source: { kind: 'service', service: 'web' },
    follow: true,
  });

  invariant(logs.kind === 'ok');

  const lines = logs.lines[Symbol.asyncIterator]();

  await lines.next();

  const rest = lines.next();

  ctx.machines.setState(seeded.machineName, 'asleep');
  ctx.clock.advance(15_000);

  const end = await rest;

  expect(end.done).toBeTrue();
});

test('it reads the log of the stack that runs when the reading starts', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const logs = await ctx.previews.readLogs({
    previewID: seeded.id,
    source: { kind: 'service', service: 'web' },
  });

  invariant(logs.kind === 'ok');

  const commit = ctx.codeHost.addCommit({
    repo: 'acme/greenhouse',
    ref: 'main',
    files: { 'preview/compose.yaml': composeText },
  });

  await ctx.previews.redeploy({ previewID: seeded.id, ref: 'main' });
  await ctx.previews.wait(seeded.id);
  await Array.fromAsync(logs.lines);

  const last = ctx.machines.runs.at(-1);

  expect({ command: last?.argv[6], commit: last?.env['PREVIEW_COMMIT'] }).toStrictEqual({
    command: 'logs',
    commit,
  });
});

test('it reads nothing when a deploy runs by the time the reading starts', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  const logs = await ctx.previews.readLogs({
    previewID: seeded.id,
    source: { kind: 'service', service: 'web' },
  });

  invariant(logs.kind === 'ok');

  ctx.machines.setBehaviour((run) => (run.argv.includes('up') ? { hangs: true } : undefined));

  await ctx.previews.redeploy({ previewID: seeded.id });

  await waitFor(() => {
    expect(ctx.machines.runs).toHaveLength(5);
  });

  const lines = await Array.fromAsync(logs.lines);

  expect({ lines, runs: ctx.machines.runs.length }).toStrictEqual({ lines: [], runs: 5 });
});

test('it refuses the call whose wake of a sleeping preview failed', async () => {
  const ctx = createTestPreviews();

  const seeded = await seedPreview(ctx);

  ctx.machines.setState(seeded.machineName, 'asleep');
  ctx.machines.setBehaviourOnce('up', { exitCode: 1 });

  const result = await ctx.previews.readLogs({
    previewID: seeded.id,
    source: { kind: 'service', service: 'web' },
  });

  expect(result).toStrictEqual({ kind: 'not-running' });
});
