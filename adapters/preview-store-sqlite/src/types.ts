import type { Generated, Selectable } from 'kysely';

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

interface BuildLinesTable {
  seq: Generated<number>;
  preview_id: string;
  at_ms: number;
  line: string;
  bytes: number;
}

interface PreviewEventsTable {
  seq: Generated<number>;
  preview_id: string;
  kind: 'created' | 'changed' | 'removed';
  fields: string;
  at_ms: Generated<number>;
}

export interface StoreSchema {
  previews: PreviewsTable;
  build_lines: BuildLinesTable;
  preview_events: PreviewEventsTable;
}

export type PreviewRow = Selectable<PreviewsTable>;
