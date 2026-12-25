import { expect, test } from 'bun:test';
import { buildMockPreviewRecord } from './build-mock-preview-record.ts';

test('it builds a default preview record', () => {
  expect(buildMockPreviewRecord()).toStrictEqual({
    id: 'pv_k3f9x2',
    repo: 'acme/greenhouse',
    source: { kind: 'ref', ref: 'main' },
    commit: expect.any(String),
    deployedCommit: expect.any(String),
    stackCommit: expect.any(String),
    composeCommit: expect.any(String),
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
  });
});

test('it applies overrides on top of the defaults', () => {
  expect(buildMockPreviewRecord({ commit: 'c' })).toMatchObject({ commit: 'c', id: 'pv_k3f9x2' });
});
