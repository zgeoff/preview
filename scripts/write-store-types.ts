import { createStoreTypes } from '../adapters/preview-store-sqlite/src/create-store-types.ts';

const types = await createStoreTypes();

await Bun.write(new URL('../adapters/preview-store-sqlite/src/types.ts', import.meta.url), types);
