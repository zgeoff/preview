import { createOpenAPISnapshot } from '../libs/contract/src/create-openapi-snapshot.ts';

const snapshot = await createOpenAPISnapshot();

await Bun.write(new URL('../libs/contract/openapi.json', import.meta.url), snapshot);
