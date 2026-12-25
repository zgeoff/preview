import type { OutputChunk } from '../types.ts';

export interface LineSplitter {
  // The whole lines that the chunk completes.
  readonly push: (chunk: OutputChunk) => string[];

  // The lines that no newline ended.
  readonly flush: () => string[];
}

interface StreamState {
  readonly decoder: TextDecoder;
  text: string;
}

export function createLineSplitter(): LineSplitter {
  const streams = new Map<OutputChunk['stream'], StreamState>();

  return {
    push: (chunk) => {
      const state = streams.get(chunk.stream) ?? { decoder: new TextDecoder(), text: '' };

      streams.set(chunk.stream, state);

      state.text += state.decoder.decode(chunk.bytes, { stream: true });

      const lines = state.text.split('\n');

      state.text = lines.pop() ?? '';

      return lines;
    },
    flush: () => {
      const rest = [...streams.values()].map((state) => state.text + state.decoder.decode());

      streams.clear();

      return rest.filter((text) => text !== '');
    },
  };
}
