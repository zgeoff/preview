import { keepLastBytes } from '@stickybeak/previews';
import type {
  PreviewFilter,
  PreviewPatch,
  PreviewRecord,
  PreviewStore,
} from '@stickybeak/previews';
import { sql } from 'kysely';
import type { Kysely, Transaction } from 'kysely';
import { parsePreviewRow } from './parse-preview-row.ts';
import { toPreviewRow } from './to-preview-row.ts';
import type { StoreSchema } from './types.ts';

const buildLogLimitBytes = 1024 * 1024;

export function createPreviewStore(db: Kysely<StoreSchema>): PreviewStore {
  return {
    insert: (record) => writeInsert(db, record),
    read: async (id) => {
      const row = await db
        .selectFrom('previews')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst();

      return row === undefined ? null : parsePreviewRow(row);
    },
    list: (filter) => readList(db, filter ?? {}),
    update: (id, patch) => writePatch(db, id, patch, false),
    updateEnded: (id, patch) => writePatch(db, id, patch, true),
    remove: async (id) => {
      await db.transaction().execute(async (trx) => {
        await trx.deleteFrom('build_lines').where('preview_id', '=', id).execute();

        const removed = await trx.deleteFrom('previews').where('id', '=', id).executeTakeFirst();

        if (removed.numDeletedRows > 0n) {
          await writeEvent(trx, id, 'removed', []);
        }
      });
    },
    appendBuildLog: async (id, lines) => {
      if (lines.length === 0) {
        return;
      }

      await db.transaction().execute(async (trx) => {
        for (const line of lines) {
          // a line longer than the log keeps its end, where the trim would drop it whole
          const text = keepLastBytes(line.text, buildLogLimitBytes);

          await trx
            .insertInto('build_lines')
            .values({
              preview_id: id,
              at_ms: line.atMs,
              line: text,
              bytes: Buffer.byteLength(text),
            })
            .execute();
        }

        await writeTrim(trx, id);
      });
    },
    clearBuildLog: async (id) => {
      await db.deleteFrom('build_lines').where('preview_id', '=', id).execute();
    },
    readBuildLog: async (id, afterSeq) => {
      const rows = await db
        .selectFrom('build_lines')
        .select(['seq', 'at_ms', 'line'])
        .where('preview_id', '=', id)
        .where('seq', '>', afterSeq ?? 0)
        .orderBy('seq')
        .execute();

      return rows.map((row) => ({ seq: row.seq, atMs: row.at_ms, text: row.line }));
    },
  };
}

function writeInsert(db: Kysely<StoreSchema>, record: PreviewRecord): Promise<boolean> {
  return db.transaction().execute(async (trx) => {
    const inserted = await trx
      .insertInto('previews')
      .values(toPreviewRow(record))
      .onConflict((conflict) => conflict.column('id').doNothing())
      .returning('id')
      .executeTakeFirst();

    if (inserted === undefined) {
      return false;
    }

    await writeEvent(trx, record.id, 'created', []);

    return true;
  });
}

async function writeEvent(
  trx: Transaction<StoreSchema>,
  previewID: string,
  kind: 'created' | 'changed' | 'removed',
  fields: readonly string[],
): Promise<void> {
  await trx
    .insertInto('preview_events')
    .values({ preview_id: previewID, kind, fields: JSON.stringify(fields) })
    .execute();
}

async function readList(db: Kysely<StoreSchema>, filter: PreviewFilter): Promise<PreviewRecord[]> {
  let query = db
    .selectFrom('previews')
    .selectAll()
    .orderBy('created_at_ms', 'desc')
    .orderBy(sql`rowid`, 'desc');

  if (filter.includeEnded !== true) {
    query = query.where('ended', 'is', null);
  }

  if (filter.repo !== undefined) {
    query = query.where('repo', '=', filter.repo);
  }

  if (filter.pullRequest !== undefined) {
    query = query.where('pull_request', '=', filter.pullRequest);
  }

  const rows = await query.execute();

  return rows.map((row) => parsePreviewRow(row));
}

function writePatch(
  db: Kysely<StoreSchema>,
  id: string,
  patch: PreviewPatch,
  isEnded: boolean,
): Promise<PreviewRecord | null> {
  return db.transaction().execute(async (trx) => {
    const operator = isEnded ? ('is not' as const) : ('is' as const);

    const row = await trx
      .selectFrom('previews')
      .selectAll()
      .where('id', '=', id)
      .where('ended', operator, null)
      .executeTakeFirst();

    if (row === undefined) {
      return null;
    }

    const record = { ...parsePreviewRow(row), ...patch };

    await trx.updateTable('previews').set(toPreviewRow(record)).where('id', '=', id).execute();

    await writeEvent(trx, id, 'changed', Object.keys(patch));

    return record;
  });
}

// Drops the oldest lines, so the log keeps its last 1 MiB.
async function writeTrim(trx: Transaction<StoreSchema>, id: string): Promise<void> {
  await sql`
    delete from build_lines where preview_id = ${id} and seq <= (
      select seq from (
        select seq, sum(bytes) over (order by seq desc) as total
        from build_lines where preview_id = ${id}
      ) where total > ${buildLogLimitBytes} order by seq desc limit 1
    )
  `.execute(trx);
}
