import { expect, test } from 'bun:test';
import { startStubServer } from '@zgeoff/testing/server';
import { createGitHubFetch } from './create-github-fetch.ts';

test.each([
  ['the API', 'https://api.github.com/repos/acme/kiln', '/repos/acme/kiln'],
  ['the archives', 'https://codeload.github.com/acme/kiln', '/_codeload/acme/kiln'],
])('it sends a request for %s to the fake', async (_name, url, path) => {
  const server = startStubServer(() => new Response('ok'));
  const sendToFake = createGitHubFetch(server.url);

  await sendToFake(url);

  expect(server.requests.map((request) => request.path)).toStrictEqual([path]);
});

test("it names an archive of the fake by GitHub's own address", async () => {
  const server = startStubServer(
    (request) =>
      new Response(null, {
        status: 302,
        headers: { location: `${new URL(request.url).origin}/_codeload/acme/kiln` },
      }),
  );

  const sendToFake = createGitHubFetch(server.url);

  const response = await sendToFake('https://api.github.com/repos/acme/kiln', {
    redirect: 'manual',
  });

  expect(response.headers.get('location')).toBe('https://codeload.github.com/acme/kiln');
});
