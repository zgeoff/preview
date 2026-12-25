import type { PullRequest } from '@stickybeak/previews';
import * as z from 'zod';
import { runWithRepoToken } from '../auth/send-to-repo.ts';
import type { RepoAccess } from '../auth/send-to-repo.ts';

const headSchema = z.object({
  sha: z.string(),

  // null once the fork it came from is deleted
  repo: z.object({ full_name: z.string() }).nullable(),
});

const pullSchema = z.object({ number: z.number(), head: headSchema });
const pullsSchema = z.array(pullSchema);

// The open pull requests whose branch is in the repo itself, from every page.
export async function listPullRequests(access: RepoAccess, repo: string): Promise<PullRequest[]> {
  const pages = await runWithRepoToken(access, repo, (token) =>
    access.client.readPages(
      { method: 'GET', path: `/repos/${repo}/pulls?state=open`, token },
      pullsSchema,
    ),
  );

  // a fork's code would run with the repo's secrets, so its pull requests get no preview
  return pages
    .flat()
    .filter((pull) => pull.head.repo?.full_name.toLowerCase() === repo.toLowerCase())
    .map((pull) => ({ number: pull.number, headCommit: pull.head.sha }));
}
