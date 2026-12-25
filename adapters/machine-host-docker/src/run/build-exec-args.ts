import { runMarker } from '../constants.ts';

export interface Exec {
  readonly containerID: string;
  readonly runID: string;
  readonly argv: readonly string[];

  // Only the names go on the command line. Docker takes each value from its own environment.
  readonly variables: readonly string[];
  readonly hasStdin: boolean;
}

// The file that tells a command it was stopped before it began.
const stopFile = '/tmp/stickybeak-stop-';

// The file that holds the code a command ended with. It is in memory, so a full disk loses no code.
const recordFile = '/dev/shm/stickybeak-exit-';

// Each command runs in a cgroup of its own, which every process it starts stays in, whatever that
// process does with its environment, its session or its parent.
const cgroup = '/sys/fs/cgroup/stickybeak-';

const wrapper = [
  `group="${cgroup}$${runMarker}"`,

  // the groups of commands that have ended. Only an empty group can be removed, and a command whose
  // new group went before it joined makes it again.
  `rmdir "${cgroup}"* 2>/dev/null`,
  'join() { mkdir -p "$group" && echo $$ > "$group/cgroup.procs"; }',
  `leave() { echo "$1" > "${recordFile}$${runMarker}"; exit "$1"; }`,
  'join || join || join || leave 125',
  `[ -e "${stopFile}$${runMarker}" ] && exit 143`,

  // a child, so the shell is left to record how it ended. The shell's own words about a signal stay
  // out of the command's stderr
  'exec 3>&2 2>/dev/null',
  '( exec "$@" 2>&3 3>&- )',
  'leave $?',
].join('\n');

export function buildExecArgs(exec: Exec): string[] {
  return [
    'exec',
    ...(exec.hasStdin ? ['--interactive'] : []),
    '--env',
    `${runMarker}=${exec.runID}`,
    ...exec.variables.flatMap((variable) => ['--env', variable]),
    exec.containerID,
    'sh',
    '-c',
    wrapper,
    'sh',
    ...exec.argv,
  ];
}

// Kills every process in the command's cgroup. The stop file is written first, so a command that
// has not begun never does. The cgroup can be removed only once it is empty, by this script or by a
// later command, so the script fails while a process is left.
const stopScript = [
  `touch "${stopFile}$1" || exit 1`,
  `trap 'rm -f "${recordFile}$1"' EXIT`,
  `group="${cgroup}$1"`,
  'for pass in $(seq 50); do',
  '  [ -d "$group" ] || exit 0',
  '  echo 1 > "$group/cgroup.kill"',
  '  rmdir "$group" && exit 0',
  '  sleep 0.1',
  'done',
  'exit 1',
].join('\n');

export function buildStopArgs(containerID: string, runID: string): string[] {
  return ['exec', containerID, 'sh', '-c', stopScript, 'sh', runID];
}

// Prints the code that the command ended with, once. It prints nothing for a command that may still
// run.
const recordScript = `cat "${recordFile}$1" && rm "${recordFile}$1"`;

export function buildRecordArgs(containerID: string, runID: string): string[] {
  return ['exec', containerID, 'sh', '-c', recordScript, 'sh', runID];
}
