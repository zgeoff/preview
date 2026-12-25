import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { isRecord } from '@zgeoff/std';

// The last `node_modules/<name>` of a path, which is the installed package that holds the file.
const packageFolderPattern = /^.*node_modules\/(?:@[^/]+\/)?[^/]+/u;
const licenceFilePattern = /^(?:licen[cs]e|notice|copying)/iu;

// The licence texts of every package whose files a bundle holds. A workspace package has no
// `node_modules` in its path, and ships under the repo's own licence.
export async function readThirdPartyNotices(
  inputs: readonly string[],
  root: string,
): Promise<string> {
  const folders = new Set(
    inputs.flatMap((input) => packageFolderPattern.exec(input)?.slice(0, 1) ?? []),
  );

  const notices = new Map<string, string>();

  for (const folder of folders) {
    const path = resolve(root, folder);

    const declared = await readFile(join(path, 'package.json'), 'utf8');

    const manifest: unknown = JSON.parse(declared);

    const files = await readdir(path);

    const licences = files.filter((file) => licenceFilePattern.test(file)).toSorted();

    if (!isRecord(manifest) || licences.length === 0) {
      throw new Error(`${folder} has no licence file to ship with the bundle`);
    }

    const texts = await Promise.all(licences.map((file) => readFile(join(path, file), 'utf8')));

    const title = `${String(manifest['name'])}@${String(manifest['version'])}`;

    notices.set(title, `## ${title}\n\n${texts.map((text) => text.trim()).join('\n\n')}\n`);
  }

  const sections = [...notices.keys()].toSorted().map((title) => notices.get(title));

  return ['This bundle holds code from these packages.\n', ...sections].join('\n');
}
