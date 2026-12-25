import { buildCLISnapshot } from '@zgeoff/orpc-cli';
import { createCLIConfig } from './create-cli-config.ts';

// The CLI's commands, flags and outputs, which `cli.json` commits.
export function createContractCLISnapshot(): string {
  return buildCLISnapshot(createCLIConfig(() => {}));
}
