import type { PreviewRecord } from '@stickybeak/previews';
import * as z from 'zod';
import type { PreviewRow } from './types.ts';

const pullRequestSchema = z.object({ kind: z.literal('pull-request'), number: z.number() });
const refSchema = z.object({ kind: z.literal('ref'), ref: z.string() });
const sourceSchema = z.discriminatedUnion('kind', [pullRequestSchema, refSchema]);
const appSchema = z.object({ port: z.number(), health: z.string(), services: z.array(z.string()) });

const stepSchema = z.enum([
  'read-compose',
  'start-machine',
  'send-source',
  'build',
  'health',
  'wake',
]);

const phaseSchema = z.enum(['queued', 'building']);

const workSchema = z.object({
  commit: z.string(),
  step: stepSchema,
  phase: phaseSchema,
  isInterrupted: z.boolean(),
  queuedAtMs: z.number(),
});

const failureSchema = z.object({ commit: z.string(), step: stepSchema, message: z.string() });
const reasonSchema = z.enum(['caller', 'closed', 'expired', 'file-removed', 'repo-removed']);
const endSchema = z.object({ atMs: z.number(), reason: reasonSchema });
const secretsSchema = z.array(z.string());

export function parsePreviewRow(row: PreviewRow): PreviewRecord {
  return {
    id: row.id,
    repo: row.repo,
    source: parseColumn(sourceSchema, row.source),
    commit: row.commit_sha,
    deployedCommit: row.deployed_commit,
    stackCommit: row.stack_commit,
    composeCommit: row.compose_commit,
    isBuilt: row.is_built === 1,
    app: row.app === null ? null : parseColumn(appSchema, row.app),
    machineName: row.machine_name,
    secrets: parseColumn(secretsSchema, row.secrets),
    createdAtMs: row.created_at_ms,
    expiresAtMs: row.expires_at_ms,
    lastUsedAtMs: row.last_used_at_ms,
    work: row.work === null ? null : parseColumn(workSchema, row.work),
    failure: row.failure === null ? null : parseColumn(failureSchema, row.failure),
    end: row.ended === null ? null : parseColumn(endSchema, row.ended),
    isPullRequestClosed: row.is_pull_request_closed === 1,
    comment: row.comment,
  };
}

function parseColumn<T>(schema: z.ZodType<T>, text: string): T {
  const value: unknown = JSON.parse(text);

  return schema.parse(value);
}
