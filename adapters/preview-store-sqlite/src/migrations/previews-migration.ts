import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

export const previewsMigration: Migration = {
  up: async (db: Kysely<unknown>) => {
    await db.schema
      .createTable('previews')
      .addColumn('id', 'text', (column) => column.primaryKey())
      .addColumn('repo', 'text', (column) => column.notNull())
      .addColumn('pull_request', 'integer')
      .addColumn('source', 'text', (column) => column.notNull())
      .addColumn('commit_sha', 'text', (column) => column.notNull())
      .addColumn('deployed_commit', 'text')
      .addColumn('stack_commit', 'text')
      .addColumn('has_stack', 'integer', (column) => column.notNull())
      .addColumn('is_built', 'integer', (column) => column.notNull())
      .addColumn('app', 'text')
      .addColumn('machine_name', 'text', (column) => column.notNull())
      .addColumn('secrets', 'text', (column) => column.notNull())
      .addColumn('created_at_ms', 'integer', (column) => column.notNull())
      .addColumn('expires_at_ms', 'integer')
      .addColumn('last_used_at_ms', 'integer', (column) => column.notNull())

      // the queue: the deploy that is queued or running
      .addColumn('work', 'text')
      .addColumn('failure', 'text')
      .addColumn('ended', 'text')
      .addColumn('is_pull_request_closed', 'integer', (column) => column.notNull())
      .addColumn('comment', 'text')
      .execute();

    await db.schema
      .createTable('build_lines')
      .addColumn('seq', 'integer', (column) => column.primaryKey().autoIncrement())
      .addColumn('preview_id', 'text', (column) => column.notNull())
      .addColumn('at_ms', 'integer', (column) => column.notNull())
      .addColumn('line', 'text', (column) => column.notNull())
      .addColumn('bytes', 'integer', (column) => column.notNull())
      .execute();

    await db.schema
      .createIndex('build_lines_by_preview')
      .on('build_lines')
      .columns(['preview_id', 'seq'])
      .execute();

    // one row for each change of a preview, written in the change's transaction
    await db.schema
      .createTable('preview_events')
      .addColumn('seq', 'integer', (column) => column.primaryKey().autoIncrement())
      .addColumn('preview_id', 'text', (column) => column.notNull())
      .addColumn('kind', 'text', (column) => column.notNull())
      .addColumn('fields', 'text', (column) => column.notNull())
      .addColumn('at_ms', 'integer', (column) =>
        column.notNull().defaultTo(sql`(cast(unixepoch('subsec') * 1000 as integer))`),
      )
      .execute();
  },
};
