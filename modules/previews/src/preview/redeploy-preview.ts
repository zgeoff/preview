import type { PreviewsContext } from '../core/create-context.ts';
import { startDeploy } from '../deploy/start-deploy.ts';
import type { PreviewError, PreviewRecord, PreviewResult } from '../types.ts';
import { readPreviewView } from './read-preview-view.ts';
import { resolveDeployCommit } from './resolve-deploy-commit.ts';

export interface Redeploy {
  readonly previewID: string;
  readonly ref?: string | undefined;
  readonly commit?: string | undefined;
}

export async function redeployPreview(
  ctx: PreviewsContext,
  input: Redeploy,
): Promise<PreviewResult> {
  const result = await ctx.operations.withDecision(input.previewID, async () => {
    const written = await writeRedeploy(ctx, input);

    return written;
  });

  if (result.kind !== 'queued') {
    return result;
  }

  // the deploy starts first: the record already says it is queued, so a failed view must not leave
  // it with nothing running
  startDeploy(ctx, result.record.id);

  const preview = await readPreviewView(ctx, result.record);

  return { kind: 'ok', preview };
}

type Written = { kind: 'queued'; record: PreviewRecord } | PreviewError;

async function writeRedeploy(ctx: PreviewsContext, input: Redeploy): Promise<Written> {
  const running = ctx.operations.find(input.previewID);

  if (running !== undefined && running.kind !== 'deploy') {
    await running.done;
  }

  const record = await ctx.store.read(input.previewID);

  if (record === null) {
    return { kind: 'preview-not-found' };
  }

  if (record.end !== null) {
    return { kind: 'preview-ended' };
  }

  if (input.ref !== undefined && record.source.kind === 'pull-request') {
    return { kind: 'follows-pull-request' };
  }

  if (record.work !== null) {
    return { kind: 'busy', status: record.work.phase };
  }

  const moved =
    input.ref === undefined
      ? { kind: 'found' as const, commit: record.commit }
      : await resolveDeployCommit(ctx, { repo: record.repo, ref: input.ref, commit: input.commit });

  if (moved.kind !== 'found') {
    return moved;
  }

  // a deploy of this preview may still be on its way out
  await ctx.operations.find(record.id)?.done;

  const nowMs = ctx.clock.now();

  const queued = await ctx.store.update(record.id, {
    commit: moved.commit,
    failure: null,
    lastUsedAtMs: nowMs,
    ...(input.ref === undefined ? {} : { source: { kind: 'ref', ref: input.ref } }),
    work: {
      commit: moved.commit,
      step: 'read-compose',
      phase: 'queued',
      isInterrupted: false,
      queuedAtMs: nowMs,
    },
  });

  return queued === null ? { kind: 'preview-ended' } : { kind: 'queued', record: queued };
}
