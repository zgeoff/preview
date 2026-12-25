import type { Database } from 'bun:sqlite';
import { buildSQLiteDialect } from '@zgeoff/kysely-bun-sqlite';
import { Kysely } from 'kysely';
import { Migrator } from 'kysely/migration';
import { previewsMigration } from './migrations/0001-previews-migration.ts';
import type { StoreSchema } from './types.ts';

export type MigratedDatabase =
  | { kind: 'migrated'; db: Kysely<StoreSchema> }
  | { kind: 'failed'; db: Kysely<StoreSchema>; message: string };

// Brings an open database forward, and turns on the foreign keys that the event check relies on.
export async function migratePreviewDatabase(sqlite: Database): Promise<MigratedDatabase> {
  sqlite.run('PRAGMA foreign_keys = ON');

  const db = new Kysely<StoreSchema>({ dialect: buildSQLiteDialect(sqlite) });

  const migrator = new Migrator({
    db,
    provider: {
      getMigrations: () => Promise.resolve({ '0001-previews': previewsMigration }),
    },
  });

  const migrated = await migrator.migrateToLatest();

  if (migrated.error === undefined) {
    return { kind: 'migrated', db };
  }

  const message = migrated.error instanceof Error ? migrated.error.message : 'unknown error';

  return { kind: 'failed', db, message };
}
