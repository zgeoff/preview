import type { TokenConfig } from '../types.ts';

// Whether the request carries a bearer token whose SHA-256 the config holds.
export function isAuthorized(
  authorization: string | null,
  tokens: readonly TokenConfig[],
): boolean {
  const token = /^Bearer (?<token>\S+)$/iu.exec(authorization ?? '')?.groups?.['token'];

  if (token === undefined) {
    return false;
  }

  const sha256 = new Bun.CryptoHasher('sha256').update(token).digest('hex');

  return tokens.some((entry) => entry.sha256 === sha256);
}
