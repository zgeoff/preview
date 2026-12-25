import type { CreatePreview } from '@stickybeak/contract';
import invariant from 'tiny-invariant';
import { buildMachineName } from '../build-machine-name.ts';
import type { PreviewsContext } from '../core/create-context.ts';
import { startDeploy } from '../deploy/start-deploy.ts';
import { findRepoConfig } from '../find-repo-config.ts';
import { parseDuration } from '../parse-duration.ts';
import type { PreviewRecord, PreviewResult, RepoConfig } from '../types.ts';
import { readPreviewView } from './read-preview-view.ts';
import { resolveDeployCommit } from './resolve-deploy-commit.ts';

export async function createPreview(
  ctx: PreviewsContext,
  input: CreatePreview,
): Promise<PreviewResult> {
  const repoConfig = findRepoConfig(ctx.config.repos, input.repo);

  if (repoConfig === null) {
    return { kind: 'repo-not-allowed', repo: input.repo };
  }

  const lifetimeMs =
    input.expiresIn === undefined ? ctx.config.expiry.defaultMs : parseDuration(input.expiresIn);

  const capMs = parseDuration(ctx.config.expiry.cap);

  invariant(lifetimeMs !== null && capMs !== null);

  if (lifetimeMs > capMs) {
    return { kind: 'expiry-over-cap', cap: ctx.config.expiry.cap };
  }

  const resolved = await resolveDeployCommit(ctx, input);

  if (resolved.kind !== 'found') {
    return resolved;
  }

  const record = await writeNewPreview(ctx, {
    input,
    repoConfig,
    lifetimeMs,
    commit: resolved.commit,
  });

  // the deploy starts first: the record already says it is queued, so a failed view must not leave
  // it with nothing running
  startDeploy(ctx, record.id);

  const preview = await readPreviewView(ctx, record);

  return { kind: 'ok', preview };
}

interface NewPreview {
  readonly input: CreatePreview;
  readonly repoConfig: RepoConfig;
  readonly lifetimeMs: number;
  readonly commit: string;
}

async function writeNewPreview(ctx: PreviewsContext, wanted: NewPreview): Promise<PreviewRecord> {
  const nowMs = ctx.clock.now();

  for (;;) {
    const id = `pv_${ctx.createID()}`;

    const record: PreviewRecord = {
      id,
      repo: wanted.input.repo,
      source: { kind: 'ref', ref: wanted.input.ref },
      commit: wanted.commit,
      deployedCommit: null,
      stackCommit: null,
      composeCommit: null,
      isBuilt: false,
      app: null,
      machineName: buildMachineName(wanted.input.repo, id),
      secrets: wanted.repoConfig.secrets ?? [],
      createdAtMs: nowMs,
      expiresAtMs: nowMs + wanted.lifetimeMs,
      lastUsedAtMs: nowMs,
      work: {
        commit: wanted.commit,
        step: 'read-compose',
        phase: 'queued',
        isInterrupted: false,
        queuedAtMs: nowMs,
      },
      failure: null,
      end: null,
      isPullRequestClosed: false,
      comment: null,
    };

    const isInserted = await ctx.store.insert(record);

    if (isInserted) {
      return record;
    }
  }
}
