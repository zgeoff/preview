import { $ } from 'bun';
import * as z from 'zod';
import type { ImageRegistry } from './types.ts';

const manifestSchema = z.object({ digest: z.string() });

// The registry that docker is logged in to, through buildx.
export function buildDockerRegistry(): ImageRegistry {
  return {
    readDigest: async (ref) => {
      const inspected =
        await $`docker buildx imagetools inspect ${ref} --format ${'{{json .Manifest}}'}`
          .quiet()
          .nothrow();

      if (inspected.exitCode === 0) {
        return manifestSchema.parse(inspected.json()).digest;
      }

      const failure = inspected.stderr.toString();

      // any other failure, such as a refused login, must not read as a missing image
      if (failure.includes(`${ref}: not found`)) {
        return null;
      }

      throw new Error(`reading ${ref} failed: ${failure.trim()}`);
    },
    writeImage: async (image) => {
      await $`docker buildx build --platform linux/amd64 --provenance=false --sbom=false --push --tag ${image.ref} --file ${image.dockerfile} ${image.context}`;
    },
  };
}
