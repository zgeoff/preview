import type { contract } from '@stickybeak/contract';
import type { ExtraCommand } from '@zgeoff/orpc-cli';
import { toExactOptional } from '@zgeoff/std';

// Writes each log line as it arrives: a line of JSON, or its text with `--human`.
export function createLogsCommand(
  writeStdout: (text: string) => void,
): ExtraCommand<typeof contract> {
  return {
    description: "Prints a preview's build log, or with --service the log of one service.",
    args: {
      'preview-id': { type: 'positional', description: 'The preview, such as pv_k3f9x2.' },
      service: { type: 'string', description: 'A service of the Compose file.' },
      tail: { type: 'number', description: 'Lines to start from. Default 200.' },
      follow: { type: 'boolean', short: 'f', description: 'Keeps printing new lines.' },
    },
    run: async (context) => {
      const service = context.values['service'];
      const tail = context.values['tail'];
      const isHuman = context.values['human'] === true;

      const lines = await context.client.previews.logs({
        previewID: String(context.values['preview-id']),
        source: typeof service === 'string' ? { kind: 'service', service } : { kind: 'build' },
        ...toExactOptional({
          tail: typeof tail === 'number' ? tail : undefined,
          follow: context.values['follow'] === true ? true : undefined,
        }),
      });

      let lineCount = 0;

      for await (const line of lines) {
        writeStdout(`${isHuman ? line.text : JSON.stringify(line)}\n`);

        lineCount += 1;
      }

      return {
        kind: 'ok',
        output: { isEnd: true, lineCount },
        human: `(${lineCount} lines)`,
      };
    },
  };
}
