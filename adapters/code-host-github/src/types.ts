export interface RepoName {
  readonly owner: string;
  readonly name: string;
}

// The one call of `fetch` that the adapter makes.
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;
