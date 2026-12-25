import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { PreviewStore } from '@stickybeak/previews';
import { buildSQLiteDialect } from '@zgeoff/kysely-bun-sqlite';
import { isRecord } from '@zgeoff/std';
import { Kysely } from 'kysely';
import { Migrator } from 'kysely/migration';
import { createPreviewStore } from './create-preview-store.ts';
import { previewsMigration } from './migrations/0001-previews-migration.ts';
import type { StoreSchema } from './types.ts';

export type OpenedPreviewStore =
  | { kind: 'open'; store: PreviewStore; close: () => Promise<void> }
  | { kind: 'locked' };

// Opens the database, takes it for this process until `close` or exit, and migrates it forward.
// A second process gets `locked`.
// Garbage collection closes an unreferenced database and drops its lock, so each one is held here.
const heldDatabases = new Set<Database>();

export async function openPreviewStore(path: string): Promise<OpenedPreviewStore> {
  mkdirSync(dirname(path), { recursive: true });

  const sqlite = new Database(path, { create: true });

  if (!probeExclusiveLock(sqlite)) {
    sqlite.close();

    return { kind: 'locked' };
  }

  heldDatabases.add(sqlite);

  const db = new Kysely<StoreSchema>({ dialect: buildSQLiteDialect(sqlite) });

  const close = async () => {
    await db.destroy();

    sqlite.close();
    heldDatabases.delete(sqlite);
  };

  const migrator = new Migrator({
    db,
    provider: {
      getMigrations: () => Promise.resolve({ '0001-previews': previewsMigration }),
    },
  });

  const migrated = await migrator.migrateToLatest();

  if (migrated.error !== undefined) {
    await close();

    throw new Error(
      `Could not migrate the database at ${path}: ${migrated.error instanceof Error ? migrated.error.message : 'unknown error'}`,
    );
  }

  return { kind: 'open', store: createPreviewStore(db), close };
}

// SQLite holds an exclusive lock for the life of the connection in this mode, and the operating
// system drops it when the process dies.
function probeExclusiveLock(sqlite: Database): boolean {
  try {
    sqlite.run('PRAGMA busy_timeout = 0');
    sqlite.run('PRAGMA locking_mode = EXCLUSIVE');
    sqlite.run('PRAGMA journal_mode = WAL');
    sqlite.run('BEGIN EXCLUSIVE');
    sqlite.run('COMMIT');

    return true;
  } catch (error) {
    if (isRecord(error) && error['code'] === 'SQLITE_BUSY') {
      return false;
    }

    throw error;
  }
}
