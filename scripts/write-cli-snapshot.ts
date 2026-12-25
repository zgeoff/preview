import { join } from 'node:path';
import { createContractCLISnapshot } from '../apps/cli/src/create-contract-cli-snapshot.ts';

await Bun.write(join(import.meta.dir, '../apps/cli/cli.json'), createContractCLISnapshot());
