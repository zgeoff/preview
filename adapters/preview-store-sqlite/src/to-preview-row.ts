import type { PreviewRecord } from '@stickybeak/previews';
import type { PreviewRow } from './types.ts';

export function toPreviewRow(record: PreviewRecord): PreviewRow {
  return {
    id: record.id,
    repo: record.repo,
    pull_request: record.source.kind === 'pull-request' ? record.source.number : null,
    source: JSON.stringify(record.source),
    commit_sha: record.commit,
    deployed_commit: record.deployedCommit,
    stack_commit: record.stackCommit,
    compose_commit: record.composeCommit,
    is_built: Number(record.isBuilt),
    app: toJSONColumn(record.app),
    machine_name: record.machineName,
    secrets: JSON.stringify(record.secrets),
    created_at_ms: record.createdAtMs,
    expires_at_ms: record.expiresAtMs,
    last_used_at_ms: record.lastUsedAtMs,
    work: toJSONColumn(record.work),
    failure: toJSONColumn(record.failure),
    ended: toJSONColumn(record.end),
    is_pull_request_closed: Number(record.isPullRequestClosed),
    comment: record.comment,
  };
}

function toJSONColumn(value: object | null): string | null {
  return value === null ? null : JSON.stringify(value);
}
