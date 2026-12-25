// The image of every machine: a Docker daemon with Compose and `tar`, named by digest.
export const machineImage =
  'docker:29.10.2-dind@sha256:2e5afaf0dca61bfd7da2939d4d446772b9fdcd2f9da0d18a4613d4a454dfb30c';

// How long `ensure`, `list`, `sleep`, `remove` and the start of `run` each take at most.
export const answerLimitMs = 60_000;

// A pull outlives the call that started it, and later calls wait for the same one.
export const pullLimitMs = 15 * 60_000;

// How long stopping a command inside its machine takes at most.
export const stopCommandLimitMs = 30_000;

// How long a machine's processes get to end before Docker kills them.
export const stopGraceSeconds = 10;
export const daemonRetryMs = 250;
export const portAttempts = 5;

export const labels = {
  deployment: 'stickybeak.deployment',
  machine: 'stickybeak.machine',

  // On a volume: which of the two it is.
  volume: 'stickybeak.volume',

  // On the data volume, which lives as long as the machine does.
  hostPort: 'stickybeak.host-port',

  // On the container: the machine port that the host port reaches.
  port: 'stickybeak.port',

  // On the container: the names of the machine's secrets, and never a value.
  secrets: 'stickybeak.secrets',
} as const;

export const dataFolder = '/var/lib/docker';

// The source folder is inside this one. A deploy replaces the source folder whole, which a mount
// point would refuse.
export const sourceRoot = '/srv';

// The variable that hands a command the ID of its run, which names its cgroup, its stop file
// and the file that holds its exit code.
export const runMarker = 'STICKYBEAK_RUN';
