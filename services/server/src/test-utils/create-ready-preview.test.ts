import { expect, test } from 'bun:test';
import { createReadyPreview } from './create-ready-preview.ts';
import { startTestServer } from './start-test-server.ts';

test('it creates a preview that is ready', async () => {
  const server = await startTestServer();
  const previewID = await createReadyPreview(server);
  const read = await server.client.previews.get({ previewID });

  expect(read.status).toBe('ready');
});
