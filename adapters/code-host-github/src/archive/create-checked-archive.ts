import { createGunzip } from 'node:zlib';
import type { Gunzip } from 'node:zlib';
import { ignoreRejection, toSettledResult } from '@zgeoff/std';
import { GitHubError } from '../client/github-error.ts';
import { ArchiveError } from './archive-error.ts';
import { createTarChecker } from './create-tar-checker.ts';
import type { TarChecker } from './create-tar-checker.ts';

// Passes a gzipped tar through, and fails the stream on an entry that leaves the repo. No byte
// goes on before the entries it holds are checked.
export function createCheckedArchive(
  source: ReadableStream<Uint8Array>,
): ReadableStream<Uint8Array> {
  const reader = source.getReader();
  const checker = createTarChecker();
  const unzip = createUnzip(checker);

  const stop = async () => {
    unzip.gunzip.destroy();

    // the source may have failed already, and its error can name the address with its token
    await toSettledResult(reader.cancel());
  };

  // the newest chunk waits for the next one, so the last goes on only after the check of the whole
  let held: Uint8Array | null = null;

  return new ReadableStream({
    pull: async (controller) => {
      try {
        for (;;) {
          const chunk = await readChunk(reader);

          if (chunk === null) {
            await unzip.finish();

            checker.finish();

            if (held !== null) {
              controller.enqueue(held);
            }

            controller.close();

            return;
          }

          await unzip.push(chunk);

          const ready = held;

          held = chunk;

          if (ready !== null) {
            controller.enqueue(ready);

            return;
          }
        }
      } catch (error) {
        await stop();

        throw error;
      }
    },
    cancel: stop,
  });
}

interface Unzip {
  readonly gunzip: Gunzip;

  // Settles once every byte that the chunk holds has been checked.
  readonly push: (chunk: Uint8Array) => Promise<void>;
  readonly finish: () => Promise<void>;
}

function createUnzip(checker: TarChecker): Unzip {
  const gunzip = createGunzip();
  const failure = Promise.withResolvers<never>();
  let isFailed = false;

  const fail = (error: unknown) => {
    isFailed = true;

    failure.reject(error);
    gunzip.destroy();
  };

  // a failure between two reads has nothing awaiting it yet
  ignoreRejection(failure.promise, 'each push and finish races the failure');

  gunzip.on('error', () => {
    fail(new ArchiveError('the source archive is not a gzipped tar'));
  });

  gunzip.on('data', (bytes: Buffer) => {
    if (isFailed) {
      return;
    }

    try {
      checker.push(bytes);
    } catch (error) {
      fail(error);
    }
  });

  return {
    gunzip,
    push: async (chunk) => {
      const flushed = Promise.withResolvers<void>();

      gunzip.write(chunk);

      gunzip.flush(() => {
        flushed.resolve();
      });

      await Promise.race([flushed.promise, failure.promise]);

      if (isFailed) {
        await failure.promise;
      }
    },
    finish: async () => {
      const ended = Promise.withResolvers<void>();

      gunzip.on('end', () => {
        ended.resolve();
      });

      gunzip.end();

      await Promise.race([ended.promise, failure.promise]);
    },
  };
}

interface ChunkReader {
  readonly read: () => Promise<{ done: boolean; value?: Uint8Array | undefined }>;
}

async function readChunk(reader: ChunkReader): Promise<Uint8Array | null> {
  try {
    const read = await reader.read();

    return read.done ? null : (read.value ?? null);
  } catch {
    throw new GitHubError('the download of the source archive broke off', null);
  }
}
