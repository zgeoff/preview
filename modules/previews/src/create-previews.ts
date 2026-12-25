import type { CreatePreview, Preview, ReadLogs } from '@stickybeak/contract';
import { waitUntil } from '@zgeoff/std';
import { waitLimitMs } from './constants.ts';
import { createContext } from './core/create-context.ts';
import type { PreviewsContext } from './core/create-context.ts';
import { applyChangedSecrets } from './passes/apply-changed-secrets.ts';
import { endExpiredPreviews } from './passes/end-expired-previews.ts';
import { holdUsedPreviews } from './passes/hold-used-previews.ts';
import { removeOldRecords } from './passes/remove-old-records.ts';
import { removeOrphanMachines } from './passes/remove-orphan-machines.ts';
import { runRecovery } from './passes/run-recovery.ts';
import { sleepIdlePreviews } from './passes/sleep-idle-previews.ts';
import { createPreview } from './preview/create-preview.ts';
import { endPreview } from './preview/end-preview.ts';
import { extendPreview } from './preview/extend-preview.ts';
import type { Extension } from './preview/extend-preview.ts';
import { openPreview } from './preview/open-preview.ts';
import { buildRecordView, readPreviewView } from './preview/read-preview-view.ts';
import { redeployPreview } from './preview/redeploy-preview.ts';
import type { Redeploy } from './preview/redeploy-preview.ts';
import { createCoalescedRunner } from './pulls/create-coalesced-runner.ts';
import { runPullRequestSync } from './pulls/run-pull-request-sync.ts';
import { readLogs } from './service/read-logs.ts';
import { runInPreview } from './service/run-in-preview.ts';
import type { Run } from './service/run-in-preview.ts';
import type {
  CommandResult,
  LogsResult,
  PreviewFilter,
  PreviewResult,
  PreviewsDependencies,
} from './types.ts';

export interface Previews {
  readonly create: (input: CreatePreview) => Promise<PreviewResult>;
  readonly read: (id: string) => Promise<PreviewResult>;
  readonly list: (filter?: PreviewFilter) => Promise<Preview[]>;
  readonly open: (id: string) => Promise<PreviewResult>;
  readonly wait: (id: string, signal?: AbortSignal) => Promise<PreviewResult>;
  readonly redeploy: (input: Redeploy) => Promise<PreviewResult>;
  readonly extend: (input: Extension) => Promise<PreviewResult>;
  readonly end: (id: string) => Promise<PreviewResult>;
  readonly readLogs: (input: ReadLogs, signal?: AbortSignal) => Promise<LogsResult>;
  readonly run: (input: Run, signal?: AbortSignal) => Promise<CommandResult>;

  // Brings one repo's previews into line with its pull requests. One read of a repo runs at a time,
  // and a call during one asks for one more.
  readonly syncPullRequests: (repo: string) => Promise<void>;
  readonly recover: () => Promise<void>;
  readonly endExpired: () => Promise<void>;
  readonly sleepIdle: () => Promise<void>;
  readonly holdUsed: () => Promise<void>;
  readonly removeOrphanMachines: () => Promise<void>;
  readonly removeOldRecords: () => Promise<void>;

  // Tries again each change of secrets that the machine host has not confirmed.
  readonly applyChangedSecrets: () => Promise<void>;

  // Stops every deploy and wake where it is, and leaves its record for the next start.
  readonly stop: () => Promise<void>;
}

const stopLimitMs = 10_000;

export function createPreviews(dependencies: PreviewsDependencies): Previews {
  const ctx = createContext(dependencies);
  const syncPullRequests = createCoalescedRunner((repo) => runPullRequestSync(ctx, repo));

  return {
    create: (input) => createPreview(ctx, input),
    read: (id) => readResult(ctx, id),
    list: async (filter) => {
      const records = await ctx.store.list(filter);
      const machines = await ctx.machines.list();

      return records.map((record) => buildRecordView(ctx, record, machines));
    },
    open: (id) => openPreview(ctx, id),
    wait: (id, signal) => waitForPreview(ctx, id, signal),
    redeploy: (input) => redeployPreview(ctx, input),
    extend: (input) => extendPreview(ctx, input),
    end: (id) => endPreview(ctx, id, 'caller'),
    readLogs: (input, signal) => readLogs(ctx, input, signal),
    run: (input, signal) => runInPreview(ctx, input, signal),
    syncPullRequests,
    recover: () => runRecovery(ctx),
    endExpired: () => endExpiredPreviews(ctx),
    sleepIdle: () => sleepIdlePreviews(ctx),
    holdUsed: () => holdUsedPreviews(ctx),
    removeOrphanMachines: () => removeOrphanMachines(ctx),
    removeOldRecords: () => removeOldRecords(ctx),
    applyChangedSecrets: () => applyChangedSecrets(ctx),
    stop: async () => {
      // some port calls take no signal, so a host that never answers gets no more than the limit
      ctx.background.run('stop every deploy and wake', () => ctx.operations.stopAll());

      await ctx.background.stop(stopLimitMs);
    },
  };
}

async function readResult(ctx: PreviewsContext, id: string): Promise<PreviewResult> {
  const record = await ctx.store.read(id);

  if (record === null) {
    return { kind: 'preview-not-found' };
  }

  const preview = await readPreviewView(ctx, record);

  return { kind: 'ok', preview };
}

async function waitForPreview(
  ctx: PreviewsContext,
  id: string,
  signal: AbortSignal | undefined,
): Promise<PreviewResult> {
  await waitUntil({
    read: async () => {
      const record = await ctx.store.read(id);

      return record;
    },
    isDone: (record) => record === null || record.work === null,
    onChange: (wake) => ctx.changes.subscribe(id, wake),
    clock: ctx.clock,
    deadlineMs: ctx.clock.now() + waitLimitMs,
    ...(signal === undefined ? {} : { signal }),
  });

  return readResult(ctx, id);
}
