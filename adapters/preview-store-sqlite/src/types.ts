// Written by `bun scripts/write-store-types.ts` from the migrations. Don't edit it by hand.
import type { Generated, Selectable } from 'kysely';

interface BuildLinesTable {
  seq: Generated<number>;
  preview_id: string;
  at_ms: number;
  line: string;
  bytes: number;
}

interface NoEventsTable {
  id: Generated<number>;
}

interface PreviewEventsTable {
  seq: Generated<number>;
  preview_id: string;
  kind: string;
  fields: string;
  at_ms: Generated<number>;
}

interface PreviewsTable {
  id: string;
  repo: string;
  pull_request: number | null;
  source: string;
  commit_sha: string;
  deployed_commit: string | null;
  stack_commit: string | null;
  compose_commit: string | null;
  is_built: number;
  app: string | null;
  machine_name: string;
  secrets: string;
  created_at_ms: number;
  expires_at_ms: number | null;
  last_used_at_ms: number;
  work: string | null;
  failure: string | null;
  ended: string | null;
  is_pull_request_closed: number;
  comment: string | null;
}

interface UnloggedChangesTable {
  preview_id: string;
  missing_event: Generated<number>;
}

export interface StoreSchema {
  build_lines: BuildLinesTable;
  no_events: NoEventsTable;
  preview_events: PreviewEventsTable;
  previews: PreviewsTable;
  unlogged_changes: UnloggedChangesTable;
}

export type PreviewRow = Selectable<PreviewsTable>;
