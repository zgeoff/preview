import type { OutputChunk } from '@stickybeak/previews';
import { ignoreRejection, toSettledResult } from '@zgeoff/std';

export interface OutputSources {
  readonly stdout: ReadableStream<Uint8Array>;
  readonly stderr: ReadableStream<Uint8Array>;

  // What the command's input ended with. An error here ends the output with it, so no caller reads
  // a command with half its input as done.
  readonly input: Promise<{ error: unknown } | null>;
}

// Both streams as one, in the order they arrive. A reader that stops reading cancels both.
export function createOutput(sources: OutputSources): AsyncIterable<OutputChunk> {
  const merged = new TransformStream<OutputChunk, OutputChunk>();

  const writer = merged.writable.getWriter();

  const writeStream = async (stream: OutputChunk['stream'], source: ReadableStream<Uint8Array>) => {
    for await (const bytes of source) {
      await writer.write({ stream, bytes });
    }
  };

  const writeAll = async () => {
    try {
      await Promise.all([
        writeStream('stdout', sources.stdout),
        writeStream('stderr', sources.stderr),
      ]);

      const failed = await sources.input;

      await (failed === null ? writer.close() : writer.abort(failed.error));
    } catch (error) {
      // the reader left, or a pipe broke
      await toSettledResult(writer.abort(error));
    }
  };

  ignoreRejection(writeAll(), 'the reader of the output sees how it ended');

  return merged.readable;
}
