import { Database } from 'bun:sqlite';
import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import invariant from 'tiny-invariant';
import * as z from 'zod';
import { migratePreviewDatabase } from './migrate-preview-database.ts';

const tableSchema = z.object({ name: z.string() });

// The source of `types.ts`: the row types of the tables that the migrations make.
export async function createStoreTypes(): Promise<string> {
  const sqlite = new Database(':memory:');

  const migrated = await migratePreviewDatabase(sqlite);

  invariant(migrated.kind === 'migrated');

  const listed = await sql`
    select name from sqlite_schema
    where type = 'table' and name not like 'sqlite_%' and name not like 'kysely_%'
    order by name
  `.execute(migrated.db);

  const tables = tableSchema.array().parse(listed.rows);
  const interfaces: string[] = [];
  const members: string[] = [];

  for (const table of tables) {
    const columns = await readColumns(migrated.db, table.name);

    const typeName = `${formatTypeName(table.name)}Table`;

    interfaces.push(
      `interface ${typeName} {\n${columns.map((column) => formatColumn(column)).join('')}}\n`,
    );

    members.push(`  ${table.name}: ${typeName};\n`);
  }

  await migrated.db.destroy();

  sqlite.close();

  return [
    "// Written by `bun scripts/write-store-types.ts` from the migrations. Don't edit it by hand.",
    "import type { Generated, Selectable } from 'kysely';\n",
    interfaces.join('\n'),
    `export interface StoreSchema {\n${members.join('')}}\n`,
    'export type PreviewRow = Selectable<PreviewsTable>;\n',
  ].join('\n');
}

const columnSchema = z.object({
  name: z.string(),
  type: z.string(),
  notnull: z.number(),
  dflt_value: z.string().nullable(),
  pk: z.number(),
});

type Column = z.infer<typeof columnSchema>;

async function readColumns<T>(db: Kysely<T>, table: string): Promise<readonly Column[]> {
  const columns = await sql`select * from pragma_table_info(${table})`.execute(db);

  return columnSchema.array().parse(columns.rows);
}

function formatTypeName(table: string): string {
  return table
    .split('_')
    .map((word) => `${word.slice(0, 1).toUpperCase()}${word.slice(1)}`)
    .join('');
}

function formatColumn(column: Column): string {
  const base = column.type.toUpperCase() === 'INTEGER' ? 'number' : 'string';
  const isFilled = column.dflt_value !== null || (column.pk !== 0 && base === 'number');
  const value = column.notnull === 1 || column.pk !== 0 ? base : `${base} | null`;

  return `  ${column.name}: ${isFilled ? `Generated<${value}>` : value};\n`;
}
