// The file that tells a command it was stopped before it began.
const stopFile = '/tmp/stickybeak-stop-';

// Each command runs in a cgroup of its own, which every process it starts stays in, whatever that
// process does with its environment, its session or its parent.
const cgroup = '/sys/fs/cgroup/stickybeak-';

const wrapper = [
  `group="${cgroup}$1"`,

  // the groups of commands that have ended. Only an empty group can be removed, and a command whose
  // new group went before it joined makes it again.
  `rmdir "${cgroup}"* 2>/dev/null`,
  'join() { mkdir -p "$group" && echo $$ > "$group/cgroup.procs"; }',
  'join || join || join || exit 125',
  `[ -e "${stopFile}$1" ] && exit 143`,
  'shift',

  // the command takes the shell's place, so impz reports the signal that ends it
  'exec "$@"',
].join('\n');

// Kills every process in the command's cgroup. The stop file is written first, so a command that
// has not begun never does. The cgroup can be removed only once it is empty, by this script or by a
// later command, so the script fails while a process is left.
const stopScript = [
  `touch "${stopFile}$1" || exit 1`,
  `group="${cgroup}$1"`,
  'for pass in $(seq 50); do',
  '  [ -d "$group" ] || exit 0',
  '  echo 1 > "$group/cgroup.kill"',
  '  rmdir "$group" && exit 0',
  '  sleep 0.1',
  'done',
  'exit 1',
].join('\n');

export function buildExecArgv(runID: string, argv: readonly string[]): string[] {
  return ['sh', '-c', wrapper, 'sh', runID, ...argv];
}

export function buildStopArgv(runID: string): string[] {
  return ['sh', '-c', stopScript, 'sh', runID];
}
