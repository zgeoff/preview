// Whether the browser marks the request as a page of its own, not an image, a frame or a prefetch.
// A script sends no such marks, and may follow a link.
export function isOwnPageRequest(headers: Headers): boolean {
  const destination = headers.get('sec-fetch-dest');
  const mode = headers.get('sec-fetch-mode');
  const purpose = headers.get('sec-purpose');

  return (
    (destination === null || destination === 'document') &&
    (mode === null || mode === 'navigate') &&
    purpose === null
  );
}
