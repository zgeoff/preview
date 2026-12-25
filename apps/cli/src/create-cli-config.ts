import { contract } from '@stickybeak/contract';
import type { CLIConfig } from '@zgeoff/orpc-cli';
import { createLogsCommand } from './commands/create-logs-command.ts';
import { createWaitCommand } from './commands/create-wait-command.ts';

// What the entry point and the snapshot both read. `writeStdout` is where `logs` streams to.
export function createCLIConfig(writeStdout: (text: string) => void) {
  return {
    name: 'stickybeak',
    contract,
    overrides: {
      'previews.create': { command: ['create'], positionals: ['repo'] },
      'previews.get': { command: ['get'], positionals: ['previewID'] },
      'previews.list': { command: ['list'] },
      'previews.open': { command: ['open'], positionals: ['previewID'] },
      'previews.wait': { hidden: true },
      'previews.redeploy': { command: ['redeploy'], positionals: ['previewID'] },
      'previews.extend': { command: ['extend'], positionals: ['previewID'] },
      'previews.end': { command: ['end'], positionals: ['previewID'] },
      'previews.run': { command: ['run'], positionals: ['previewID', 'service', 'argv'] },
    },
    extra: { wait: createWaitCommand(), logs: createLogsCommand(writeStdout) },
  } satisfies CLIConfig<typeof contract>;
}
