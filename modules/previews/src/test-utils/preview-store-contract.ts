import { expect } from 'bun:test';
import type { PreviewStore } from '../types.ts';
import { buildMockPreviewRecord } from './build-mock-preview-record.ts';

// The tests that every preview store passes. Each one takes a new, empty store.
export const previewStoreContract: readonly (readonly [
  string,
  (createStore: () => Promise<PreviewStore>) => Promise<void>,
])[] = [
  [
    'reads back a record it inserted',
    async (createStore) => {
      const store = await createStore();

      const record = buildMockPreviewRecord({
        source: { kind: 'pull-request', number: 7 },
        work: { commit: 'b', step: 'build', phase: 'building', isInterrupted: true, queuedAtMs: 5 },
        failure: { commit: 'b', step: 'health', message: 'no answer' },
        expiresAtMs: null,
        app: null,
        comment: 'hello',
      });

      const isInserted = await store.insert(record);
      const read = await store.read(record.id);

      expect({ isInserted, read }).toStrictEqual({ isInserted: true, read: record });
    },
  ],

  [
    'refuses a second record with an ID in use',
    async (createStore) => {
      const store = await createStore();

      await store.insert(buildMockPreviewRecord({ comment: 'first' }));

      const isInserted = await store.insert(buildMockPreviewRecord({ comment: 'second' }));
      const read = await store.read('pv_k3f9x2');

      expect({ isInserted, comment: read?.comment }).toStrictEqual({
        isInserted: false,
        comment: 'first',
      });
    },
  ],

  [
    'reads null for an unknown ID',
    async (createStore) => {
      const store = await createStore();
      const read = await store.read('pv_none00');

      expect(read).toBeNull();
    },
  ],

  [
    'lists live previews newest first, by repo and pull request',
    async (createStore) => {
      const store = await createStore();

      await store.insert(buildMockPreviewRecord({ id: 'pv_old000', createdAtMs: 1 }));
      await store.insert(buildMockPreviewRecord({ id: 'pv_new000', createdAtMs: 3 }));

      await store.insert(
        buildMockPreviewRecord({
          id: 'pv_pull00',
          createdAtMs: 2,
          repo: 'acme/shed',
          source: { kind: 'pull-request', number: 7 },
        }),
      );

      await store.insert(
        buildMockPreviewRecord({ id: 'pv_gone00', end: { atMs: 4, reason: 'caller' } }),
      );

      const live = await store.list();
      const ofRepo = await store.list({ repo: 'acme/greenhouse', includeEnded: true });
      const ofPullRequest = await store.list({ pullRequest: 7 });

      expect({
        live: live.map((record) => record.id),
        ofRepo: ofRepo.map((record) => record.id),
        ofPullRequest: ofPullRequest.map((record) => record.id),
      }).toStrictEqual({
        live: ['pv_new000', 'pv_pull00', 'pv_old000'],
        ofRepo: ['pv_gone00', 'pv_new000', 'pv_old000'],
        ofPullRequest: ['pv_pull00'],
      });
    },
  ],

  [
    'changes a live preview and returns it',
    async (createStore) => {
      const store = await createStore();

      await store.insert(buildMockPreviewRecord());

      const updated = await store.update('pv_k3f9x2', { commit: 'c', stackCommit: null });

      expect(updated).toStrictEqual(buildMockPreviewRecord({ commit: 'c', stackCommit: null }));
    },
  ],

  [
    'leaves an ended preview alone on a change meant for a live one',
    async (createStore) => {
      const store = await createStore();

      const ended = buildMockPreviewRecord({ end: { atMs: 4, reason: 'expired' } });

      await store.insert(ended);

      const updated = await store.update('pv_k3f9x2', { end: null });
      const read = await store.read('pv_k3f9x2');

      expect({ updated, read }).toStrictEqual({ updated: null, read: ended });
    },
  ],

  [
    'changes an ended preview only through the change for ended ones',
    async (createStore) => {
      const store = await createStore();

      await store.insert(buildMockPreviewRecord({ id: 'pv_live00' }));
      await store.insert(buildMockPreviewRecord({ end: { atMs: 4, reason: 'closed' } }));

      const live = await store.updateEnded('pv_live00', { isPullRequestClosed: true });
      const ended = await store.updateEnded('pv_k3f9x2', { isPullRequestClosed: true });

      expect({ live, ended: ended?.isPullRequestClosed }).toStrictEqual({
        live: null,
        ended: true,
      });
    },
  ],

  [
    'deletes a record with its build log',
    async (createStore) => {
      const store = await createStore();

      await store.insert(buildMockPreviewRecord());
      await store.appendBuildLog('pv_k3f9x2', [{ atMs: 1, text: 'step 1' }]);
      await store.remove('pv_k3f9x2');

      const read = await store.read('pv_k3f9x2');
      const lines = await store.readBuildLog('pv_k3f9x2');

      expect({ read, lines }).toStrictEqual({ read: null, lines: [] });
    },
  ],

  [
    'reads the build lines after a sequence number, in order',
    async (createStore) => {
      const store = await createStore();

      await store.insert(buildMockPreviewRecord());

      await store.appendBuildLog('pv_k3f9x2', [
        { atMs: 1, text: 'one' },
        { atMs: 2, text: 'two' },
      ]);

      await store.appendBuildLog('pv_k3f9x2', [{ atMs: 3, text: 'three' }]);

      const all = await store.readBuildLog('pv_k3f9x2');
      const rest = await store.readBuildLog('pv_k3f9x2', all[0]?.seq);

      expect(rest.map((line) => [line.atMs, line.text])).toStrictEqual([
        [2, 'two'],
        [3, 'three'],
      ]);
    },
  ],

  [
    'forgets the build log when asked to clear it',
    async (createStore) => {
      const store = await createStore();

      await store.insert(buildMockPreviewRecord());
      await store.appendBuildLog('pv_k3f9x2', [{ atMs: 1, text: 'one' }]);
      await store.clearBuildLog('pv_k3f9x2');

      const lines = await store.readBuildLog('pv_k3f9x2');

      expect(lines).toStrictEqual([]);
    },
  ],

  [
    'keeps only the last 1 MiB of a build log',
    async (createStore) => {
      const store = await createStore();

      const half = 'x'.repeat(512 * 1024);

      await store.insert(buildMockPreviewRecord());

      await store.appendBuildLog('pv_k3f9x2', [
        { atMs: 1, text: half },
        { atMs: 2, text: half },
        { atMs: 3, text: 'end' },
      ]);

      const lines = await store.readBuildLog('pv_k3f9x2');

      expect(lines.map((line) => line.atMs)).toStrictEqual([2, 3]);
    },
  ],

  [
    'keeps the last 1 MiB of a line longer than that',
    async (createStore) => {
      const store = await createStore();

      await store.insert(buildMockPreviewRecord());
      await store.appendBuildLog('pv_k3f9x2', [{ atMs: 1, text: `${'x'.repeat(1024 * 1024)}end` }]);

      const lines = await store.readBuildLog('pv_k3f9x2');

      expect(lines.map((line) => [line.text.length, line.text.slice(-4)])).toStrictEqual([
        [1024 * 1024, 'xend'],
      ]);
    },
  ],
];
