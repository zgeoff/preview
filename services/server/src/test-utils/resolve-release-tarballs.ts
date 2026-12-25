import { createTempDir } from '@zgeoff/testing/fs';
import * as z from 'zod';
import { packPackages } from '../../../../scripts/release/pack-packages.ts';

const tarballSchema = z.object({ file: z.string(), version: z.string() });

export interface ReleaseTarballs {
  // The folder that holds the tarballs.
  readonly folder: string;
  readonly packed: readonly z.infer<typeof tarballSchema>[];
}

// The tarballs that a test installs: the ones the release job is about to upload, which it names in
// PACKED and TARBALLS, or with no PACKED, a pack of the test's own.
export async function resolveReleaseTarballs(root: string): Promise<ReleaseTarballs> {
  const given = process.env['PACKED'];

  if (given === undefined) {
    const folder = createTempDir('tarballs').path;

    return { folder, packed: await packPackages(root, folder) };
  }

  return {
    folder: String(process.env['TARBALLS']),
    packed: z.array(tarballSchema).parse(JSON.parse(given)),
  };
}
