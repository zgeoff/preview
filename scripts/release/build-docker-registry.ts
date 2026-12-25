import { $ } from 'bun';
import * as z from 'zod';
import type { ImageRegistry } from './types.ts';

const labelsSchema = z.record(z.string(), z.string());
const configSchema = z.object({ Labels: labelsSchema.optional() });
const platformImageSchema = z.object({ config: configSchema.optional() });
const manifestSchema = z.object({ digest: z.string() });
const inspectedSchema = z.object({ manifest: manifestSchema, image: platformImageSchema });

// The label that names the commit an image is built from.
const revisionLabel = 'org.opencontainers.image.revision';

// The registry that docker is logged in to, through buildx.
export function buildDockerRegistry(): ImageRegistry {
  return {
    readImage: async (ref) => {
      const inspected = await $`docker buildx imagetools inspect ${ref} --format ${'{{json .}}'}`
        .quiet()
        .nothrow();

      if (inspected.exitCode === 0) {
        const found = inspectedSchema.parse(inspected.json());

        return {
          digest: found.manifest.digest,
          revision: found.image.config?.Labels?.[revisionLabel] ?? null,
        };
      }

      const failure = inspected.stderr.toString();

      // any other failure, such as a refused login, must not read as a missing image
      if (failure.includes(`${ref}: not found`)) {
        return null;
      }

      throw new Error(`reading ${ref} failed: ${failure.trim()}`);
    },
    writeImage: async (image) => {
      await $`docker buildx build --platform linux/amd64 --provenance=false --sbom=false --label ${`${revisionLabel}=${image.revision}`} --push --tag ${image.ref} --file ${image.dockerfile} ${image.context}`;
    },
  };
}
