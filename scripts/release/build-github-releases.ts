import { $ } from 'bun';
import * as z from 'zod';
import type { ReleaseStore } from './types.ts';

const assetSchema = z.object({ name: z.string(), state: z.string() });
const assetsSchema = z.object({ assets: z.array(assetSchema) });

// The repo's releases on GitHub, through gh.
export function buildGitHubReleases(): ReleaseStore {
  return {
    readAssetNames: async (tag) => {
      const output: unknown = await $`gh release view ${tag} --json assets`.quiet().json();

      return assetsSchema
        .parse(output)
        .assets.filter((asset) => asset.state === 'uploaded')
        .map((asset) => asset.name);
    },
    writeAsset: async (tag, path) => {
      // an upload that GitHub cut off leaves an empty asset under the name, which gh refuses to
      // upload over without the flag
      await $`gh release upload ${tag} ${path} --clobber`.quiet();
    },
  };
}
