import { join } from 'node:path';
import { $ } from 'bun';
import invariant from 'tiny-invariant';
import * as z from 'zod';
import { buildDockerRegistry } from './build-docker-registry.ts';
import { buildReleaseManifest } from './build-release-manifest.ts';
import { readReleaseHistory } from './read-release-history.ts';
import type { ImageBuild, ImageRegistry, ReleaseStore } from './types.ts';

export interface ImageReleaseDependencies {
  // A checkout of the commit, with the whole history and every tag.
  readonly root: string;
  readonly commit: string;

  // An existing folder to write release.json in.
  readonly outDir: string;
  readonly registry: ImageRegistry;
  readonly releases: ReleaseStore;
  readonly log: (message: string) => void;
}

const imageRepositories = {
  server: 'ghcr.io/zgeoff/stickybeak',
  machine: 'ghcr.io/zgeoff/stickybeak-machine',
};

const manifestFile = 'release.json';

// Ships the images and release.json of the release tagged at the commit, when there is one.
// release.json goes last, so a reader that finds it finds both images. A rerun finishes a release
// that stopped halfway, and keeps each image that the registry already holds under the version.
export async function runImageRelease(dependencies: ImageReleaseDependencies): Promise<void> {
  const history = await readReleaseHistory(dependencies.root, dependencies.commit);

  const tag = history.tag;

  if (tag === null) {
    dependencies.log('no release tag points at this commit, so there is nothing to release');

    return;
  }

  const assets = await dependencies.releases.readAssetNames(tag);

  if (assets.includes(manifestFile)) {
    dependencies.log(`${tag} already holds ${manifestFile}, so it is released`);

    return;
  }

  const version = tag.slice(1);

  const serverImage = await writeMissingImage(dependencies, {
    ref: `${imageRepositories.server}:${version}`,
    dockerfile: join(dependencies.root, 'services/server/Dockerfile'),
    context: dependencies.root,
  });

  const machineImage = await writeMissingImage(dependencies, {
    ref: `${imageRepositories.machine}:${version}`,
    dockerfile: join(dependencies.root, 'images/machine/Dockerfile'),
    context: join(dependencies.root, 'images/machine'),
  });

  const manifest = buildReleaseManifest({
    tag,
    commit: dependencies.commit,
    serverImage,
    machineImage,
    since: history.since,
    migrations: history.migrations,
  });

  const path = join(dependencies.outDir, manifestFile);

  await Bun.write(path, `${JSON.stringify(manifest, null, 2)}\n`);
  await dependencies.releases.writeAsset(tag, path);

  dependencies.log(`released ${tag}`);
}

// The image by digest, built and pushed only when the registry lacks its tag, so a published digest
// never changes.
async function writeMissingImage(
  dependencies: ImageReleaseDependencies,
  image: ImageBuild,
): Promise<string> {
  const published = await dependencies.registry.readDigest(image.ref);

  if (published !== null) {
    dependencies.log(`${image.ref} is published at ${published}`);

    return `${image.ref}@${published}`;
  }

  await dependencies.registry.writeImage(image);

  const digest = await dependencies.registry.readDigest(image.ref);

  invariant(digest !== null, `${image.ref} is missing after its push`);

  dependencies.log(`pushed ${image.ref} at ${digest}`);

  return `${image.ref}@${digest}`;
}

const assetSchema = z.object({ name: z.string(), state: z.string() });
const assetsSchema = z.object({ assets: z.array(assetSchema) });

function buildGitHubReleases(): ReleaseStore {
  return {
    readAssetNames: async (tag) => {
      const output: unknown = await $`gh release view ${tag} --json assets`.quiet().json();

      return assetsSchema
        .parse(output)
        .assets.filter((asset) => asset.state === 'uploaded')
        .map((asset) => asset.name);
    },
    writeAsset: async (tag, path) => {
      await $`gh release upload ${tag} ${path}`;
    },
  };
}

if (import.meta.main) {
  const commit = process.env['SHA'];
  const outDir = process.env['RUNNER_TEMP'];

  invariant(commit !== undefined && outDir !== undefined, 'SHA and RUNNER_TEMP must be set');

  await runImageRelease({
    root: process.cwd(),
    commit,
    outDir,
    registry: buildDockerRegistry(),
    releases: buildGitHubReleases(),
    log: (message) => {
      process.stdout.write(`${message}\n`);
    },
  });
}
