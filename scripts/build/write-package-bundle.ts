import { rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import invariant from 'tiny-invariant';
import * as z from 'zod';
import { readThirdPartyNotices } from './read-third-party-notices.ts';

// A published program names one command.
const manifestSchema = z.object({ bin: z.record(z.string(), z.string()) });

// Bundles a published program into the one file its `bin` names, with every package it imports, and
// writes their licences beside it.
export async function writePackageBundle(folder: string): Promise<void> {
  const declared: unknown = await Bun.file(join(folder, 'package.json')).json();

  const manifest = manifestSchema.parse(declared);
  const [outfile] = Object.values(manifest.bin);

  invariant(outfile !== undefined);

  const output = resolve(folder, outfile);

  await rm(join(folder, 'dist'), { recursive: true, force: true });

  const built = await Bun.build({
    entrypoints: [join(folder, 'src/main.ts')],
    target: 'bun',
    metafile: true,
  });

  const [bundle] = built.outputs;

  invariant(built.success && bundle !== undefined && built.metafile !== undefined);

  const code = await bundle.text();

  await Bun.write(output, code, { mode: 0o755 });

  const notices = await readThirdPartyNotices(Object.keys(built.metafile.inputs), process.cwd());

  await Bun.write(join(folder, 'dist/THIRD-PARTY-NOTICES.txt'), notices);
}

if (import.meta.main) {
  await writePackageBundle(resolve(process.argv[2] ?? '.'));
}
