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
const wrapper = `[ -e "${stopFile}$${runMarker}" ] && exit 143; exec "$@"`;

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

// Kills every process that carries the command's marker, children too, wherever they moved in the
// process tree. The stop file is written first, so a command that has not begun never does.
const stopScript = [
  `touch "${stopFile}$1"`,
  'for pass in 1 2 3; do',
  '  for process in /proc/[0-9]*; do',
  `    if tr '\\0' '\\n' < "$process/environ" 2>/dev/null | grep -qxF "${runMarker}=$1"; then`,
  `      kill -KILL "\${process#/proc/}" 2>/dev/null`,
  '    fi',
  '  done',
  'done',
  'true',
].join('\n');

export function buildStopArgs(containerID: string, runID: string): string[] {
  return ['exec', containerID, 'sh', '-c', stopScript, 'sh', runID];
}
