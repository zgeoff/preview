import { expect, test } from 'bun:test';
import { createContractCLISnapshot } from './create-contract-cli-snapshot.ts';

// parsed, because the formatter lays the committed file out its own way
test('it matches cli.json to the contract and the CLI config', async () => {
  const committed: unknown = await Bun.file(new URL('../cli.json', import.meta.url)).json();

  const snapshot: unknown = JSON.parse(createContractCLISnapshot());

  expect(snapshot, 'run `bun scripts/write-cli-snapshot.ts`').toStrictEqual(committed);
});
