import type { DeployStep, ErrorKind, LogLine, Preview, RunResult } from '@stickybeak/contract';
import type { Clock } from '@zgeoff/std';

export interface MachineSpec {
  readonly name: string;
  readonly port: number;
  readonly secrets: readonly string[];
}

export interface Machine {
  readonly name: string;
  readonly state: 'awake' | 'asleep';
  readonly url: string;
  readonly lastRequestAt: string | null;
}

export interface MachineCommand {
  readonly argv: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly stdin?: ReadableStream<Uint8Array>;
  readonly signal?: AbortSignal;
}

export interface OutputChunk {
  readonly stream: 'stdout' | 'stderr';
  readonly bytes: Uint8Array;
}

export interface RunningCommand {
  readonly kind: 'started';
  readonly output: AsyncIterable<OutputChunk>;

  // Null when the caller stopped the command, the connection dropped or the machine went away. A
  // command that a signal ended inside the machine may report 128 plus the signal's number.
  readonly exitCode: Promise<number | null>;
}

export type EnsureResult =
  | { kind: 'awake'; machine: Machine }
  | { kind: 'no-room'; of: 'memory' | 'disk' }
  | { kind: 'unknown' };

export interface MachineHost {
  readonly ensure: (spec: MachineSpec) => Promise<EnsureResult>;
  readonly list: () => Promise<readonly Machine[]>;
  readonly sleep: (
    name: string,
  ) => Promise<{ kind: 'asleep' } | { kind: 'refused'; reason: string }>;

  // Keeps an awake machine awake for `forMs`, on a host that puts machines to sleep by itself. A
  // `sleep` still works.
  readonly hold: (name: string, forMs: number) => Promise<void>;
  readonly remove: (name: string) => Promise<void>;
  readonly run: (
    name: string,
    command: MachineCommand,
  ) => Promise<RunningCommand | { kind: 'not-found' }>;
}

export interface PullRequest {
  readonly number: number;
  readonly headCommit: string;
}

export interface CommitQuery {
  readonly repo: string;
  readonly ref: string;
  readonly commit?: string | undefined;
}

export type ResolvedCommit =
  | { kind: 'found'; commit: string }
  | { kind: 'ref-not-found' }
  | { kind: 'commit-not-in-ref' };

export interface PullRequestRef {
  readonly repo: string;
  readonly number: number;
}

export interface CommitRef {
  readonly repo: string;
  readonly commit: string;
}

export interface FileRef extends CommitRef {
  readonly path: string;
}

export interface PullRequestComment {
  readonly repo: string;
  readonly pullRequest: number;
  readonly body: string;
}

export interface CodeHost {
  readonly listRepos: () => Promise<readonly string[]>;
  readonly listPullRequests: (repo: string) => Promise<readonly PullRequest[]>;
  readonly isPullRequestOpen: (input: PullRequestRef) => Promise<boolean>;
  readonly resolveCommit: (input: CommitQuery) => Promise<ResolvedCommit>;
  readonly readFile: (input: FileRef) => Promise<string | null>;
  readonly readSource: (input: CommitRef) => Promise<ReadableStream<Uint8Array>>;
  readonly writeComment: (input: PullRequestComment) => Promise<void>;
}

// What the service validates of a Compose file.
export interface ComposeApp {
  readonly port: number;
  readonly health: string;
  readonly services: readonly string[];
}

// The deploy that is queued or running. It is the store's queue.
export interface DeployWork {
  readonly commit: string;
  readonly step: DeployStep;
  readonly phase: 'queued' | 'building';
  readonly isInterrupted: boolean;
  readonly queuedAtMs: number;
}

export interface DeployFailure {
  readonly commit: string;
  readonly step: DeployStep;
  readonly message: string;
}

export interface PreviewEnd {
  readonly atMs: number;
  readonly reason: 'caller' | 'closed' | 'expired' | 'file-removed' | 'repo-removed';
}

export interface PreviewRecord {
  readonly id: string;
  readonly repo: string;
  readonly source: Preview['source'];
  readonly commit: string;

  // What the newest successful deploy ran.
  readonly deployedCommit: string | null;

  // What the stack in the machine runs now, or null when no successful deploy is in place.
  readonly stackCommit: string | null;

  // The commit of the stack the machine may hold, which the next deploy takes down, or null when
  // there is none. It differs from `stackCommit` after a deploy that failed or was cut off.
  readonly composeCommit: string | null;

  // Whether the stack in the machine got past its build.
  readonly isBuilt: boolean;
  readonly app: ComposeApp | null;
  readonly machineName: string;
  readonly secrets: readonly string[];
  readonly createdAtMs: number;
  readonly expiresAtMs: number | null;
  readonly lastUsedAtMs: number;
  readonly work: DeployWork | null;
  readonly failure: DeployFailure | null;
  readonly end: PreviewEnd | null;
  readonly isPullRequestClosed: boolean;

  // The text of the pull request's comment as last written.
  readonly comment: string | null;
}

export type PreviewPatch = Partial<Omit<PreviewRecord, 'id' | 'repo' | 'machineName'>>;

export interface PreviewFilter {
  readonly repo?: string | undefined;
  readonly pullRequest?: number | undefined;
  readonly includeEnded?: boolean | undefined;
}

export interface BuildLine {
  readonly seq: number;
  readonly atMs: number;
  readonly text: string;
}

export interface NewBuildLine {
  readonly atMs: number;
  readonly text: string;
}

export interface PreviewStore {
  // Returns false, and writes nothing, when a record already has the ID.
  readonly insert: (record: PreviewRecord) => Promise<boolean>;
  readonly read: (id: string) => Promise<PreviewRecord | null>;

  // Newest first.
  readonly list: (filter?: PreviewFilter) => Promise<readonly PreviewRecord[]>;

  // Changes a live preview, and returns null for an ended or unknown one, so no late result
  // revives a preview.
  readonly update: (id: string, patch: PreviewPatch) => Promise<PreviewRecord | null>;
  readonly updateEnded: (id: string, patch: PreviewPatch) => Promise<PreviewRecord | null>;

  // Deletes the record and its build log.
  readonly remove: (id: string) => Promise<void>;

  // Keeps the last 1 MiB of text.
  readonly appendBuildLog: (id: string, lines: readonly NewBuildLine[]) => Promise<void>;
  readonly clearBuildLog: (id: string) => Promise<void>;

  // The lines after the given sequence number, oldest first.
  readonly readBuildLog: (id: string, afterSeq?: number) => Promise<readonly BuildLine[]>;
}

export interface RepoConfig {
  // 'acme/greenhouse', or 'acme/*' for every repo of that owner.
  readonly name: string;
  readonly secrets?: readonly string[] | undefined;
}

export interface PreviewsConfig {
  readonly publicURL: string;
  readonly repos: readonly RepoConfig[];
  readonly expiry: { readonly defaultMs: number; readonly cap: string };
  readonly idleAfterMs: number;
}

export interface PreviewsDependencies {
  readonly machines: MachineHost;
  readonly codeHost: CodeHost;
  readonly store: PreviewStore;
  readonly clock: Clock;

  // Six lower-case letters and digits.
  readonly createID: () => string;

  // A GET that follows no redirect. Null when nothing answered.
  readonly probeApp: (url: string, signal: AbortSignal) => Promise<{ status: number } | null>;
  readonly log: (message: string) => void;
  readonly config: PreviewsConfig;
}

export type PreviewError =
  | { kind: Exclude<ErrorKind, ErrorWithData> }
  | { kind: 'repo-not-allowed'; repo: string }
  | { kind: 'ref-not-found'; ref: string }
  | { kind: 'commit-not-in-ref'; commit: string; ref: string }
  | { kind: 'compose-file-missing'; commit: string }
  | { kind: 'expiry-over-cap'; cap: string }
  | { kind: 'busy'; status: 'queued' | 'building' }
  | { kind: 'service-not-found'; services: readonly string[] };

type ErrorWithData =
  | 'repo-not-allowed'
  | 'ref-not-found'
  | 'commit-not-in-ref'
  | 'compose-file-missing'
  | 'expiry-over-cap'
  | 'busy'
  | 'service-not-found';

// How a wake ended. A deploy and a sleep report `done`.
export type WakeOutcome = 'done' | 'no-room' | 'failed';

export type PreviewResult = { kind: 'ok'; preview: Preview } | PreviewError;

export type LogsResult = { kind: 'ok'; lines: AsyncIterable<LogLine> } | PreviewError;

export type CommandResult = { kind: 'ok'; result: RunResult } | PreviewError;
