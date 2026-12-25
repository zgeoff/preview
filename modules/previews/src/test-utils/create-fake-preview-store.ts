import { outputLimitBytes } from '../constants.ts';
import { keepLastBytes } from '../keep-last-bytes.ts';
import type { BuildLine, PreviewRecord, PreviewStore } from '../types.ts';
import { makeAsync } from './make-async.ts';

export interface FakePreviewStore extends PreviewStore {
  // Every later `update` throws and writes nothing.
  readonly failUpdates: () => void;
}

export function createFakePreviewStore(): FakePreviewStore {
  const records = new Map<string, PreviewRecord>();
  const logs = new Map<string, BuildLine[]>();

  let seq = 0;
  let isUpdateFailing = false;

  const write = (id: string, patch: Partial<PreviewRecord>, isEnded: boolean) => {
    const record = records.get(id);

    if (record === undefined || (record.end !== null) !== isEnded) {
      return null;
    }

    const next = structuredClone({ ...record, ...patch });

    records.set(id, next);

    return structuredClone(next);
  };

  return {
    failUpdates: () => {
      isUpdateFailing = true;
    },
    insert: makeAsync((record) => {
      if (records.has(record.id)) {
        return false;
      }

      records.set(record.id, structuredClone(record));

      return true;
    }),
    read: makeAsync((id) => structuredClone(records.get(id) ?? null)),
    list: makeAsync((filter = {}) =>
      [...records.values()]
        .filter(
          (record) =>
            (filter.includeEnded === true || record.end === null) &&
            (filter.repo === undefined || record.repo === filter.repo) &&
            (filter.pullRequest === undefined ||
              (record.source.kind === 'pull-request' &&
                record.source.number === filter.pullRequest)),
        )
        .toReversed()
        .toSorted((left, right) => right.createdAtMs - left.createdAtMs)
        .map((record) => structuredClone(record)),
    ),
    update: makeAsync((id, patch) => {
      if (isUpdateFailing) {
        throw new Error('the disk is full');
      }

      return write(id, patch, false);
    }),
    updateEnded: makeAsync((id, patch) => write(id, patch, true)),
    remove: makeAsync((id) => {
      records.delete(id);
      logs.delete(id);
    }),
    appendBuildLog: makeAsync((id, lines) => {
      const kept = logs.get(id) ?? [];

      for (const line of lines) {
        seq += 1;

        kept.push({ seq, atMs: line.atMs, text: keepLastBytes(line.text, outputLimitBytes) });
      }

      let size = kept.reduce((total, line) => total + Buffer.byteLength(line.text), 0);

      while (size > outputLimitBytes) {
        size -= Buffer.byteLength(kept.shift()?.text ?? '');
      }

      logs.set(id, kept);
    }),
    clearBuildLog: makeAsync((id) => {
      logs.delete(id);
    }),
    readBuildLog: makeAsync((id, afterSeq = 0) =>
      (logs.get(id) ?? []).filter((line) => line.seq > afterSeq),
    ),
  };
}
