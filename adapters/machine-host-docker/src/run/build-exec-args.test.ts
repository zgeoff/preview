import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { waitFor } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import { buildExecArgs, buildStopArgs } from './build-exec-args.ts';

function setupTest() {
  const cgroups = createTempDir('cgroups').path;
  const temp = createTempDir('temp').path;

  // Runs the stop script here, with plain folders in place of the machine's.
  const runStop = async (tempFolder: string) => {
    const argv = buildStopArgs('abc', 'run-1')
      .slice(2)
      .map((arg) =>
        arg.replaceAll('/tmp', () => tempFolder).replaceAll('/sys/fs/cgroup', () => cgroups),
      );

    const child = Bun.spawn(argv, { stdout: 'ignore', stderr: 'ignore' });

    onTestFinished(() => {
      child.kill();
    });

    const exitCode = await child.exited;

    return exitCode;
  };

  return { cgroups, temp, runStop };
}

test('#buildExecArgs names each variable and gives no value', () => {
  const args = buildExecArgs({
    containerID: 'abc',
    runID: 'run-1',
    argv: ['docker', 'compose', 'up'],
    variables: ['MAIL_API_KEY'],
    hasStdin: true,
  });

  expect(args).toStrictEqual([
    'exec',
    '--interactive',
    '--env',
    'STICKYBEAK_RUN=run-1',
    '--env',
    'MAIL_API_KEY',
    'abc',
    'sh',
    '-c',
    [
      'group="/sys/fs/cgroup/stickybeak-$STICKYBEAK_RUN"',
      'rmdir "/sys/fs/cgroup/stickybeak-"* 2>/dev/null',
      'join() { mkdir -p "$group" && echo $$ > "$group/cgroup.procs"; }',
      'leave() { echo "$1" > "/dev/shm/stickybeak-exit-$STICKYBEAK_RUN"; exit "$1"; }',
      'join || join || join || leave 125',
      '[ -e "/tmp/stickybeak-stop-$STICKYBEAK_RUN" ] && exit 143',
      'exec 3>&2 2>/dev/null',
      '( exec "$@" 2>&3 3>&- )',
      'leave $?',
    ].join('\n'),
    'sh',
    'docker',
    'compose',
    'up',
  ]);
});

test('#buildStopArgs hands the run to the script as an argument', () => {
  const args = buildStopArgs('abc', 'run-1');

  expect([args.slice(0, 4), args.slice(5)]).toStrictEqual([
    ['exec', 'abc', 'sh', '-c'],
    ['sh', 'run-1'],
  ]);
});

test('#buildStopArgs stops a run whose group another command removes first', async () => {
  const ctx = setupTest();
  const group = join(ctx.cgroups, 'stickybeak-run-1');

  mkdirSync(group);

  const stopping = ctx.runStop(ctx.temp);

  await waitFor(() => {
    expect(existsSync(join(group, 'cgroup.kill'))).toBe(true);
  });

  rmSync(group, { recursive: true });

  const exitCode = await stopping;

  expect(exitCode).toBe(0);
});

test('#buildStopArgs fails when the stop marker cannot be written', async () => {
  const ctx = setupTest();

  const exitCode = await ctx.runStop(join(ctx.temp, 'missing'));

  expect(exitCode).not.toBe(0);
});
