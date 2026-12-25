import { createHmac, timingSafeEqual } from 'node:crypto';

// Whether the header is GitHub's signature of the body, compared in constant time.
export function hasValidSignature(
  secret: string,
  body: Uint8Array,
  header: string | null,
): boolean {
  const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(body).digest('hex')}`);
  const given = Buffer.from(header ?? '');

  // the comparison takes only equal lengths, and the length of a signature is no secret
  return given.length === expected.length && timingSafeEqual(given, expected);
}
