import { ignoreRejection } from '@zgeoff/std';
import type { ProcessInput } from '../types.ts';

export interface InputWrite {
  readonly source: ReadableStream<Uint8Array>;
  readonly input: ProcessInput;

  // Resolves when the process ends, so a source that sends nothing more holds nothing up.
  readonly ended: Promise<unknown>;

  // Stops the command before its input closes, so it never takes a cut input for a whole one.
  readonly stop: () => Promise<void>;
}

// Streams the source into the process. Returns the error that the source ended with.
export async function writeInput(write: InputWrite): Promise<{ error: unknown } | null> {
  const reader = write.source.getReader();

  const cancel = async () => {
    try {
      await reader.cancel();
    } catch {
      // the source failed already
    }
  };

  const cancelAtEnd = async () => {
    await write.ended;
    await cancel();
  };

  ignoreRejection(cancelAtEnd(), 'the write ends without the source');

  let failure: { error: unknown } | null = null;

  for (;;) {
    let chunk: Awaited<ReturnType<typeof reader.read>>;

    try {
      chunk = await reader.read();
    } catch (error) {
      failure = { error };

      await write.stop();

      break;
    }

    if (chunk.done) {
      break;
    }

    try {
      await write.input.write(chunk.value);
    } catch {
      // the process reads no more, and its exit code says how it ended
      await cancel();

      break;
    }
  }

  try {
    await write.input.close();
  } catch {
    // the process has gone
  }

  return failure;
}
