import { $ } from 'bun';
import type { Migration } from './types.ts';

export interface ReleaseHistory {
  // The release tag on the commit, or null when none points at it.
  readonly tag: string | null;

  // The tag of the release before, or null for the first release.
  readonly since: string | null;
  readonly migrations: readonly Migration[];
}

const releaseTagPattern = /^v\d+\.\d+\.\d+$/u;

// What git says about a commit's release. It needs the whole history and every tag.
export async function readReleaseHistory(root: string, commit: string): Promise<ReleaseHistory> {
  const at = await readLines(root, ['tag', '--points-at', commit]);

  const tags = at.filter((name) => releaseTagPattern.test(name));

  if (tags.length > 1) {
    throw new Error(`more than one release tag points at ${commit}: ${tags.join(', ')}`);
  }

  const tag = tags[0] ?? null;

  const merged = await readLines(root, ['tag', '--merged', commit, '--sort=-v:refname']);

  const since = merged.find((name) => releaseTagPattern.test(name) && name !== tag) ?? null;

  const added = await readMigrations(root, commit);

  const released = since === null ? [] : await readMigrations(root, since);

  const known = new Set(released.map((migration) => migration.version));

  return { tag, since, migrations: added.filter((migration) => !known.has(migration.version)) };
}

async function readLines(root: string, args: readonly string[]): Promise<string[]> {
  const output = await $`git -C ${root} ${args}`.quiet().text();

  return output.split('\n').filter((line) => line !== '');
}

const migrationFolder = 'adapters/preview-store-sqlite/src/migrations/';
const migrationPattern = /\/(?<version>\d{4})-(?<name>[^/]+)-migration\.ts$/u;

async function readMigrations(root: string, ref: string): Promise<Migration[]> {
  const paths = await readLines(root, ['ls-tree', '-r', '--name-only', ref, migrationFolder]);

  return paths.flatMap((path) => {
    const found = migrationPattern.exec(path)?.groups;

    return found === undefined
      ? []
      : [{ version: Number(found['version']), name: String(found['name']) }];
  });
}
