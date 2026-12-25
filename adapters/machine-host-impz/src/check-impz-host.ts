import { ORPCError, readErrorStatus, readFeatures } from '@impz/client';
import type { ImpdFeature } from '@impz/client';
import { createClient } from './client/create-client.ts';
import { toImpzError } from './client/to-impz-error.ts';
import { withTimeLimit } from './client/with-time-limit.ts';
import { answerLimitMs } from './constants.ts';
import type { ImpzConnection } from './types.ts';

export type ImpzCheck =
  | { kind: 'ok' }
  | { kind: 'unauthorized' }
  | { kind: 'no-https' }
  | { kind: 'no-egress' }
  | { kind: 'missing-features'; features: readonly string[] }
  | { kind: 'failed'; message: string };

// What the adapter relies on. An impz without one drops the field it covers unread.
const neededFeatures: readonly ImpdFeature[] = [
  'backupOptOut',
  'destroyIdCheck',
  'execRequire',
  'projects',
  'publicEgress',
];

// Whether the impz host and the token can hold this deployment's machines.
export async function checkImpzHost(connection: ImpzConnection): Promise<ImpzCheck> {
  const client = createClient(connection);

  try {
    return await withTimeLimit(connection.clock, answerLimitMs, async (signal) => {
      const info = await client.system.info(undefined, { signal });
      const features = await readFeatures(client, { signal });

      const missing = neededFeatures.filter((feature) => features[feature] !== true);

      if (missing.length > 0) {
        return { kind: 'missing-features' as const, features: missing };
      }

      // every machine is made under the public policy, which needs the host's firewall
      if (info.egress?.isEnforced === false) {
        return { kind: 'no-egress' as const };
      }

      return info.https === undefined || info.https === null
        ? { kind: 'no-https' as const }
        : { kind: 'ok' as const };
    });
  } catch (error) {
    if (error instanceof ORPCError && readErrorStatus(error) === 401) {
      return { kind: 'unauthorized' };
    }

    return { kind: 'failed', message: toImpzError(error, connection.token).message };
  }
}
