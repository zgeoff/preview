import { expect, test } from 'bun:test';
import { buildExecArgs, buildStopArgs } from './build-exec-args.ts';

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
      'join || join || join || exit 125',
      '[ -e "/tmp/stickybeak-stop-$STICKYBEAK_RUN" ] && exit 143',
      'exec "$@"',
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
