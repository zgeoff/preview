import { sign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';

export interface AppJWTClaims {
  readonly appClientID: string;
  readonly privateKey: KeyObject;
  readonly nowMs: number;
}

// GitHub allows 10 minutes at most, and refuses a time of issue ahead of its own clock.
const backdateSeconds = 60;
const lifetimeSeconds = 540;

// The JWT that signs a request in as the App.
export function signAppJWT(claims: AppJWTClaims): string {
  const nowSeconds = Math.floor(claims.nowMs / 1000);
  const header = encodeSegment({ alg: 'RS256', typ: 'JWT' });

  const payload = encodeSegment({
    iss: claims.appClientID,
    iat: nowSeconds - backdateSeconds,
    exp: nowSeconds + lifetimeSeconds,
  });

  const signed = `${header}.${payload}`;
  const signature = sign('RSA-SHA256', Buffer.from(signed), claims.privateKey);

  return `${signed}.${signature.toString('base64url')}`;
}

function encodeSegment(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}
