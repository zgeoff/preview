import type { Clock } from '@zgeoff/std';

export interface ProcessSpec {
  readonly argv: readonly string[];

  // Set on top of the environment of this process.
  readonly env?: Readonly<Record<string, string>>;

  // Whether the caller writes to the process's stdin.
  readonly hasStdin?: boolean;
}

export interface ProcessInput {
  // Resolves once the bytes are on their way. Rejects when the process reads no more.
  readonly write: (bytes: Uint8Array) => Promise<void>;
  readonly close: () => Promise<void>;
}

export interface RunningProcess {
  // Null when the spec asked for no stdin.
  readonly stdin: ProcessInput | null;
  readonly stdout: ReadableStream<Uint8Array>;
  readonly stderr: ReadableStream<Uint8Array>;

  // Null when a signal ended the process.
  readonly exited: Promise<number | null>;
  readonly kill: () => void;
}

export type SpawnProcess = (spec: ProcessSpec) => RunningProcess;

// A port on 127.0.0.1 that nothing listens on, outside the ones given.
export type ReadFreePort = (taken: ReadonlySet<number>) => Promise<number>;

export interface DockerSecret {
  // The environment variable that holds the value in each command.
  readonly variable: string;
  readonly valueFile: string;
}

export interface MachineHostContext {
  readonly deployment: string;
  readonly maxAwake: number;
  readonly secrets: Readonly<Record<string, DockerSecret>>;
  readonly spawn: SpawnProcess;
  readonly clock: Clock;
  readonly readFreePort: ReadFreePort;
}
