import type { PreviewRecord } from '../types.ts';

export function buildMockPreviewRecord(overrides: Partial<PreviewRecord> = {}): PreviewRecord {
  return {
    id: 'pv_k3f9x2',
    repo: 'acme/greenhouse',
    source: { kind: 'ref', ref: 'main' },
    commit: 'a'.repeat(40),
    deployedCommit: 'a'.repeat(40),
    stackCommit: 'a'.repeat(40),
    composeCommit: '0000001aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    isBuilt: true,
    app: { port: 8080, health: '/', services: ['web'] },
    machineName: 'greenhouse-k3f9x2',
    secrets: ['mail'],
    createdAtMs: 1000,
    expiresAtMs: 90_000,
    lastUsedAtMs: 2000,
    work: null,
    failure: null,
    end: null,
    isPullRequestClosed: false,
    comment: null,
    ...overrides,
  };
}
