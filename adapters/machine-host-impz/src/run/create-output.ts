import type { OutputChunk } from '@stickybeak/previews';

export interface OutputSources {
  readonly stdout: ReadableStream<Uint8Array>;
  readonly stderr: ReadableStream<Uint8Array>;

  // What the command's input ended with. An error here ends the output with it, so no caller reads
  // a command with half its input as done.
  readonly input: Promise<{ error: unknown } | null>;

  // Called when the reader stops reading before the end.
  readonly drop: () => Promise<void>;
}

interface Read {
  readonly stream: OutputChunk['stream'];

  // undefined once the stream has ended
  readonly bytes: Uint8Array | undefined;
}

// Both streams as one, in the order they arrive, read only as fast as the reader takes them.
export function createOutput(sources: OutputSources): AsyncIterable<OutputChunk> {
  const readers = {
    stdout: sources.stdout.getReader(),
    stderr: sources.stderr.getReader(),
  };

  const open = new Set<OutputChunk['stream']>(['stdout', 'stderr']);
  const pending = new Map<OutputChunk['stream'], Promise<Read>>();

  const readStream = async (stream: OutputChunk['stream']): Promise<Read> => {
    const result = await readers[stream].read();

    return { stream, bytes: result.done ? undefined : result.value };
  };

  return new ReadableStream<OutputChunk>({
    pull: async (controller) => {
      while (open.size > 0) {
        for (const stream of open) {
          if (!pending.has(stream)) {
            pending.set(stream, readStream(stream));
          }
        }

        const read = await Promise.race(pending.values());

        pending.delete(read.stream);

        if (read.bytes === undefined) {
          open.delete(read.stream);
        } else {
          controller.enqueue({ stream: read.stream, bytes: read.bytes });

          return;
        }
      }

      const failed = await sources.input;

      if (failed === null) {
        controller.close();
      } else {
        controller.error(failed.error);
      }
    },
    cancel: async () => {
      await sources.drop();
    },
  });
}
