import { ignoreRejection } from '@zgeoff/std';

export interface InputWrite {
  readonly source: ReadableStream<Uint8Array>;

  // Resolves once impz has room for more.
  readonly write: (chunk: Uint8Array) => Promise<void>;
  readonly close: () => Promise<void>;

  // Resolves when the command ends, so a source that sends nothing more holds nothing up.
  readonly ended: Promise<unknown>;

  // Stops the command before its input closes, so it never takes a cut input for a whole one.
  readonly stop: () => Promise<void>;
}

// Streams the source into the command. Returns the error that the source ended with.
export async function writeInput(input: InputWrite): Promise<{ error: unknown } | null> {
  const reader = input.source.getReader();

  const cancel = async () => {
    try {
      await reader.cancel();
    } catch {
      // the source failed already
    }
  };

  const cancelAtEnd = async () => {
    await input.ended;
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

      await input.stop();

      break;
    }

    if (chunk.done) {
      break;
    }

    try {
      await input.write(chunk.value);
    } catch {
      // the command reads no more, and its exit code says how it ended
      await cancel();

      break;
    }
  }

  try {
    await input.close();
  } catch {
    // the command has gone
  }

  return failure;
}
