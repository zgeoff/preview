import type { PreviewsDependencies } from '../types.ts';

export interface HealthAddress {
  readonly url: string;
  readonly health: string;
}

// One GET of the health path. Healthy is any 2xx or 3xx answer before the signal aborts.
export async function probeHealth(
  dependencies: Pick<PreviewsDependencies, 'probeApp'>,
  address: HealthAddress,
  signal: AbortSignal,
): Promise<boolean> {
  if (signal.aborted) {
    return false;
  }

  const aborted = Promise.withResolvers<null>();

  const handleAbort = () => {
    aborted.resolve(null);
  };

  signal.addEventListener('abort', handleAbort, { once: true });

  try {
    const request = dependencies.probeApp(buildHealthURL(address), signal);

    const answer = await Promise.race([request, aborted.promise]);

    return answer !== null && answer.status >= 200 && answer.status < 400;
  } catch {
    return false;
  } finally {
    signal.removeEventListener('abort', handleAbort);
  }
}

// Sets the health path on the machine's URL, so a value such as `//example.com` can't change the
// host.
export function buildHealthURL(address: HealthAddress): string {
  const url = new URL(address.url);

  const [path = '/', ...query] = address.health.split('?');

  url.pathname = path;
  url.search = query.join('?');

  return url.href;
}
