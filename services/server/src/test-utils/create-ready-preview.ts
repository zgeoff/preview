import type { TestServer } from './start-test-server.ts';

// Creates a preview of `main` over the API and waits for its deploy to end.
export async function createReadyPreview(server: TestServer): Promise<string> {
  const created = await server.client.previews.create({ repo: 'acme/greenhouse', ref: 'main' });

  await server.client.previews.wait({ previewID: created.previewID });

  return created.previewID;
}
