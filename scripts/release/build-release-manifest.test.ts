import { expect, test } from 'bun:test';
import { buildReleaseManifest } from './build-release-manifest.ts';

test('it builds a release.json that names both images by digest and the added migrations', () => {
  const manifest = buildReleaseManifest({
    tag: 'v0.2.0',
    commit: '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c',
    serverImage: `ghcr.io/example/kiln:0.2.0@sha256:${'a1'.repeat(32)}`,
    machineImage: `ghcr.io/example/kiln-machine:0.2.0@sha256:${'b2'.repeat(32)}`,
    since: 'v0.1.0',
    migrations: [{ version: 2, name: 'glaze' }],
  });

  expect(manifest).toStrictEqual({
    format: 1,
    version: '0.2.0',
    tag: 'v0.2.0',
    commit: '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c',
    images: { server: `ghcr.io/example/kiln:0.2.0@sha256:${'a1'.repeat(32)}` },
    sandboxImages: { machine: `ghcr.io/example/kiln-machine:0.2.0@sha256:${'b2'.repeat(32)}` },
    migrations: {
      since: 'v0.1.0',
      added: [{ version: 2, name: 'glaze' }],
      readableByReleaseBefore: false,
    },
  });
});

test.each([
  { since: null, readable: null },
  { since: 'v0.1.0', readable: true },
])('it says a release with no new migration after $since is readable: $readable', (row) => {
  const manifest = buildReleaseManifest({
    tag: 'v0.2.0',
    commit: '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c',
    serverImage: `ghcr.io/example/kiln:0.2.0@sha256:${'a1'.repeat(32)}`,
    machineImage: `ghcr.io/example/kiln-machine:0.2.0@sha256:${'b2'.repeat(32)}`,
    since: row.since,
    migrations: [],
  });

  expect(manifest.migrations.readableByReleaseBefore).toBe(row.readable);
});

test('it rejects an image with no digest', () => {
  expect(() =>
    buildReleaseManifest({
      tag: 'v0.2.0',
      commit: '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c',
      serverImage: 'ghcr.io/example/kiln:0.2.0',
      machineImage: `ghcr.io/example/kiln-machine:0.2.0@sha256:${'b2'.repeat(32)}`,
      since: null,
      migrations: [],
    }),
  ).toThrowWithMessage(Error, /fails its schema/u);
});
