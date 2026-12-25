import { expect, test } from 'bun:test';
import { delimiter } from 'node:path';
import { updateEnv } from '@zgeoff/testing';
import { createStubBin } from '@zgeoff/testing/bin';
import { createTempDir } from '@zgeoff/testing/fs';
import { buildDockerRegistry } from './build-docker-registry.ts';

function setupTest() {
  const bin = createTempDir('docker-bin').path;

  updateEnv('PATH', `${bin}${delimiter}${process.env['PATH'] ?? ''}`);

  return { bin, registry: buildDockerRegistry() };
}

test('it reads the digest of an image and the commit that its label names', async () => {
  const ctx = setupTest();

  createStubBin(ctx.bin, 'docker', {
    answers: [
      {
        args: ['buildx', 'imagetools', 'inspect', 'example.test/kiln:1.2.3'],
        stdout: JSON.stringify({
          manifest: { digest: 'sha256:feed' },
          image: { config: { Labels: { 'org.opencontainers.image.revision': 'c0ffee' } } },
        }),
      },
    ],
  });

  const image = await ctx.registry.readImage('example.test/kiln:1.2.3');

  expect(image).toStrictEqual({ digest: 'sha256:feed', revision: 'c0ffee' });
});

test('it reads no commit for an image that has no labels', async () => {
  const ctx = setupTest();

  createStubBin(ctx.bin, 'docker', {
    answers: [
      {
        args: ['buildx', 'imagetools', 'inspect', 'example.test/kiln:1.2.3'],
        stdout: JSON.stringify({ manifest: { digest: 'sha256:feed' }, image: { config: {} } }),
      },
    ],
  });

  const image = await ctx.registry.readImage('example.test/kiln:1.2.3');

  expect(image).toStrictEqual({ digest: 'sha256:feed', revision: null });
});

test('it labels the image it pushes with its commit', async () => {
  const ctx = setupTest();
  const docker = createStubBin(ctx.bin, 'docker', { answers: [{ args: ['buildx', 'build'] }] });

  await ctx.registry.writeImage({
    ref: 'example.test/kiln:1.2.3',
    dockerfile: '/tmp/kiln/Dockerfile',
    context: '/tmp/kiln',
    revision: 'c0ffee',
  });

  expect(docker.readCalls()[0]?.argv).toContain('org.opencontainers.image.revision=c0ffee');
});
