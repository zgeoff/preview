import { expect, test } from 'bun:test';
import * as z from 'zod';

function setupTest() {
  const root = import.meta.dir;
  const readText = (path: string) => Bun.file(`${root}/${path}`).text();

  const readJSON = async (path: string): Promise<unknown> => {
    const parsed: unknown = await Bun.file(`${root}/${path}`).json();

    return parsed;
  };

  return { root, readText, readJSON };
}

test('it releases every workspace package at the one version of the repo', async () => {
  const ctx = setupTest();

  const rootManifest = await ctx.readJSON('package.json');
  const releaseConfig = await ctx.readJSON('release-please-config.json');
  const releaseVersions = await ctx.readJSON('.release-please-manifest.json');

  const patternList = z.array(z.string());
  const workspaceShape = z.object({ packages: patternList });
  const workspace = z.object({ workspaces: workspaceShape }).parse(rootManifest);
  const entryShape = z.object({ 'extra-files': z.array(z.unknown()) });
  const packagesShape = z.object({ '.': entryShape });
  const config = z.object({ packages: packagesShape }).parse(releaseConfig);
  const versionShape = z.object({ version: z.string() });
  const released = z.object({ '.': z.string() }).parse(releaseVersions);
  const paths: string[] = [];

  for (const pattern of workspace.workspaces.packages) {
    paths.push(...new Bun.Glob(`${pattern}/package.json`).scanSync(ctx.root));
  }

  paths.sort((left, right) => left.localeCompare(right));

  const manifests = await Promise.all(paths.map((path) => ctx.readJSON(path)));

  const versions = manifests.map((found) => versionShape.parse(found).version);
  const listed = Array.from(paths, (path) => ({ type: 'json', path, jsonpath: '$.version' }));
  const expected = Array.from(paths, () => released['.']);

  expect({ listed: config.packages['.']['extra-files'], versions }).toStrictEqual({
    listed,
    versions: expected,
  });
});

test('it tags a release as v<version>, which the release scripts read', async () => {
  const ctx = setupTest();

  const config = await ctx.readJSON('release-please-config.json');

  expect(config).toMatchObject({ 'include-component-in-tag': false, 'release-type': 'node' });
});

test('it keeps the server image on the pinned Bun', async () => {
  const ctx = setupTest();

  const pinned = await ctx.readText('.bun-version');
  const dockerfile = await ctx.readText('services/server/Dockerfile');

  const tags = [...dockerfile.matchAll(/^FROM oven\/bun:(?<tag>[^@\s]+)@sha256:/gmu)].map(
    (found) => found.groups?.['tag'],
  );

  expect(tags).toStrictEqual([`${pinned.trim()}-slim`, `${pinned.trim()}-slim`]);
});
