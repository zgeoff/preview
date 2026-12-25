import { toSettledResult } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';

export type LimitedBody =
  | { kind: 'read'; bytes: Uint8Array }
  | { kind: 'too-large' }
  | { kind: 'too-slow' }
  | { kind: 'broken' };

const mostBytes = 1024 * 1024;
const longestMs = 10_000;

// Reads a request's body of at most 1 MiB that arrives within 10 seconds, and reads no further
// than either limit.
export async function readLimitedBody(request: Request, clock: Clock): Promise<LimitedBody> {
  if (Number(request.headers.get('content-length') ?? '0') > mostBytes) {
    return { kind: 'too-large' };
  }

  const reader = request.body?.getReader();

  if (reader === undefined) {
    return { kind: 'read', bytes: new Uint8Array() };
  }

  const late = Promise.withResolvers<LimitedBody>();

  const cancel = clock.schedule(() => {
    late.resolve({ kind: 'too-slow' });
  }, longestMs);

  const body = await Promise.race([readChunks(reader), late.promise]);

  cancel();

  // a body that was read whole has nothing left to cancel
  if (body.kind !== 'read') {
    await toSettledResult(reader.cancel());
  }

  return body;
}

async function readChunks(
  reader: Pick<ReadableStreamDefaultReader<Uint8Array>, 'read'>,
): Promise<LimitedBody> {
  const chunks: Uint8Array[] = [];
  let length = 0;

  try {
    for (;;) {
      const read = await reader.read();

      if (read.done) {
        return { kind: 'read', bytes: Buffer.concat(chunks) };
      }

      length += read.value.length;

      if (length > mostBytes) {
        return { kind: 'too-large' };
      }

      chunks.push(read.value);
    }
  } catch {
    return { kind: 'broken' };
  }
}
