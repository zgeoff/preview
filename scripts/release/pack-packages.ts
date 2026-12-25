import { appendFile, mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { $ } from 'bun';
import invariant from 'tiny-invariant';
import * as z from 'zod';
import { writePackageBundle } from '../build/write-package-bundle.ts';

// The packages that go to npm. Every other package is bundled into one of them.
const publishedFolders = ['apps/cli', 'services/server'];

// One entry of the `packed` list that the shared npm-publish workflow takes. `folder` is the
// package's path in the repo, and `file` is the tarball's path under the tarballs folder.
export interface PackedTarball {
  readonly folder: string;
  readonly name: string;
  readonly version: string;
  readonly file: string;
  readonly sha256: string;
}

const manifestSchema = z.object({ name: z.string(), version: z.string() });

// bun packs, because it turns catalog: and workspace: ranges into exact versions, which npm publish
// ships unchanged.
export async function packPackages(root: string, outDir: string): Promise<PackedTarball[]> {
  const packed: PackedTarball[] = [];

  for (const folder of publishedFolders) {
    const packageDir = join(root, folder);
    const destination = join(outDir, folder);

    await writePackageBundle(packageDir);
    await mkdir(destination, { recursive: true });
    await removeTarballs(destination);

    await $`bun pm pack --quiet --destination ${destination}`.cwd(packageDir).quiet();

    const names = await readdir(destination);

    const tarball = names.find((name) => name.endsWith('.tgz'));

    invariant(tarball !== undefined);

    const file = `${folder}/${tarball}`;

    const declared: unknown = await Bun.file(join(packageDir, 'package.json')).json();

    const manifest = manifestSchema.parse(declared);

    const bytes = await Bun.file(join(outDir, file)).bytes();

    const sha256 = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');

    packed.push({ folder, ...manifest, file, sha256 });
  }

  return packed;
}

// Drops what an earlier pack left in the folder, so it holds only this version's tarball: the one the
// list names, and the only one a publish of the folder's *.tgz sends.
async function removeTarballs(folder: string): Promise<void> {
  const names = await readdir(folder);

  const tarballs = names.filter((name) => name.endsWith('.tgz'));

  await Promise.all(tarballs.map((name) => rm(join(folder, name))));
}

if (import.meta.main) {
  const outDir = process.env['TARBALLS'];

  invariant(outDir !== undefined && outDir !== '', 'TARBALLS names no folder for the tarballs');

  const packed = await packPackages(process.cwd(), outDir);

  const list = JSON.stringify(packed);

  process.stdout.write(`${list}\n`);

  const output = process.env['GITHUB_OUTPUT'];

  if (output !== undefined && output !== '') {
    await appendFile(output, `packed=${list}\n`);
  }
}
