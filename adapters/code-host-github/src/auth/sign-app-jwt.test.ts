import { expect, test } from 'bun:test';
import { generateKeyPairSync, verify } from 'node:crypto';
import { signAppJWT } from './sign-app-jwt.ts';

test('it signs a JWT that starts a minute ago and ends within 10 minutes', () => {
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwt = signAppJWT({ appClientID: 'Iv1.kiln', privateKey: keys.privateKey, nowMs: 600_000 });
  const [header = '', payload = '', signature = ''] = jwt.split('.');
  const claims: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString());

  const isSigned = verify(
    'RSA-SHA256',
    Buffer.from(`${header}.${payload}`),
    keys.publicKey,
    Buffer.from(signature, 'base64url'),
  );

  expect({ claims, isSigned }).toStrictEqual({
    claims: { iss: 'Iv1.kiln', iat: 540, exp: 1140 },
    isSigned: true,
  });
});
