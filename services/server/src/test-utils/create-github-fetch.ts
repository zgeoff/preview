const apiOrigin = 'https://api.github.com';
const archiveOrigin = 'https://codeload.github.com';

// A `fetch` that sends GitHub's two addresses to a fake GitHub's loopback server, which serves the
// archives below `/_codeload`. It hands the adapter the addresses that GitHub itself would.
export function createGitHubFetch(
  fakeURL: string,
): (url: string, init?: RequestInit) => Promise<Response> {
  return async (url, init) => {
    const target = url.startsWith(archiveOrigin)
      ? url.replace(archiveOrigin, `${fakeURL}/_codeload`)
      : url.replace(apiOrigin, fakeURL);

    const response = await fetch(target, init);

    const location = response.headers.get('location');

    if (location === null) {
      return response;
    }

    const headers = new Headers(response.headers);

    headers.set('location', location.replace(`${fakeURL}/_codeload`, archiveOrigin));

    return new Response(response.body, { status: response.status, headers });
  };
}
