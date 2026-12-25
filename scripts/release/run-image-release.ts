import { join } from 'node:path';
import invariant from 'tiny-invariant';
import { buildDockerRegistry } from './build-docker-registry.ts';
import { buildGitHubReleases } from './build-github-releases.ts';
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
    await requireShipped(dependencies, history.since);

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
    revision: dependencies.commit,
  });

  const machineImage = await writeMissingImage(dependencies, {
    ref: `${imageRepositories.machine}:${version}`,
    dockerfile: join(dependencies.root, 'images/machine/Dockerfile'),
    context: join(dependencies.root, 'images/machine'),
    revision: dependencies.commit,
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

// The run of a release's own commit ships it. GitHub can drop that run from its queue, and a later
// run then tags a release that nothing ships, so the later run fails and says so.
async function requireShipped(
  dependencies: ImageReleaseDependencies,
  tag: string | null,
): Promise<void> {
  if (tag === null) {
    return;
  }

  const assets = await dependencies.releases.readAssetNames(tag);

  if (!assets.includes(manifestFile)) {
    throw new Error(
      `${tag} is tagged and holds no ${manifestFile}, so no run finished it; rerun the main run of its commit, as docs/runbooks/release.md shows`,
    );
  }
}

// The image by digest, built and pushed only when the registry lacks its tag, so a published digest
// never changes. A published image must name the release's commit, since release.json claims that
// commit for it.
async function writeMissingImage(
  dependencies: ImageReleaseDependencies,
  image: ImageBuild,
): Promise<string> {
  const published = await dependencies.registry.readImage(image.ref);

  if (published !== null) {
    if (published.revision !== image.revision) {
      throw new Error(
        `${image.ref} is published from ${published.revision ?? 'an unnamed commit'}, not ${image.revision}; delete that version of the package on GitHub, then rerun this job`,
      );
    }

    dependencies.log(`${image.ref} is published at ${published.digest}`);

    return `${image.ref}@${published.digest}`;
  }

  await dependencies.registry.writeImage(image);

  const written = await dependencies.registry.readImage(image.ref);

  invariant(written !== null, `${image.ref} is missing after its push`);

  dependencies.log(`pushed ${image.ref} at ${written.digest}`);

  return `${image.ref}@${written.digest}`;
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
