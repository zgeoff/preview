import type { Imp, ImpClient } from '@impz/client';
import type { Machine } from '@stickybeak/previews';
import { ImpzError } from '../impz-error.ts';

// The machine that an imp is. Its URL is the HTTPS address that impz reports for it, which no name
// rule here can stand in for. The imp's own `url` field is the address on the impz host.
export async function readMachine(
  client: ImpClient,
  imp: Imp,
  signal: AbortSignal,
): Promise<Machine> {
  const urls = await client.imps.url({ name: imp.id }, { signal });

  if (urls.https === null) {
    throw new ImpzError(
      `impz has no HTTPS address for ${imp.name}. Set up HTTPS on the impz host.`,
    );
  }

  return {
    name: imp.name,
    state: imp.state === 'running' ? 'awake' : 'asleep',
    url: urls.https,

    // the client hands a time over as a date
    lastRequestAt: imp.lastRequestAt === undefined ? null : imp.lastRequestAt.toISOString(),
  };
}
