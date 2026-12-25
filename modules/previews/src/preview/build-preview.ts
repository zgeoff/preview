import type { Preview } from '@stickybeak/contract';
import { pickStatus } from './pick-status.ts';
import type { StatusFacts } from './pick-status.ts';

export function buildPreview(facts: StatusFacts, publicURL: string): Preview {
  const record = facts.record;
  const status = pickStatus(facts);
  const failure = status === 'failed' ? record.failure : null;

  return {
    previewID: record.id,
    repo: record.repo,
    source: record.source,
    status,
    commit: record.commit,
    deployedCommit: record.deployedCommit,
    linkURL: `${publicURL}/open/${record.id}`,
    url: facts.machine?.url ?? null,
    failure: failure === null ? null : { step: failure.step, message: failure.message },
    createdAt: new Date(record.createdAtMs).toISOString(),
    expiresAt: record.expiresAtMs === null ? null : new Date(record.expiresAtMs).toISOString(),
  };
}
