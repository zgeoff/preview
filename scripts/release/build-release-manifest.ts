import schema from '@zgeoff/release-manifest' with { type: 'json' };
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { Migration } from './types.ts';

export interface ReleaseManifestInput {
  readonly tag: string;
  readonly commit: string;

  // Each image by digest, as `<repository>:<version>@sha256:<digest>`.
  readonly serverImage: string;
  readonly machineImage: string;

  // The tag of the release before, or null for the first release.
  readonly since: string | null;

  // The store migrations that the release before lacks.
  readonly migrations: readonly Migration[];
}

// The release.json of one release. Throws when it fails the shared schema. A release publishes no
// config schema, which the format leaves optional.
export function buildReleaseManifest(input: ReleaseManifestInput) {
  const manifest = {
    format: 1,
    version: input.tag.slice(1),
    tag: input.tag,
    commit: input.commit,
    images: { server: input.serverImage },

    // the server's machine host runs it, so the host needs it before a rollout
    sandboxImages: { machine: input.machineImage },
    migrations: {
      since: input.since,
      added: input.migrations,

      // the server refuses a database that holds a migration it doesn't know
      readableByReleaseBefore: input.since === null ? null : input.migrations.length === 0,
    },
  };

  const validate = new Ajv2020({ allErrors: true }).compile(schema);

  if (!validate(manifest)) {
    throw new Error(`release.json fails its schema: ${JSON.stringify(validate.errors)}`);
  }

  return manifest;
}
