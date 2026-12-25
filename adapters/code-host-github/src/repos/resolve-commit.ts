import type { CommitQuery, ResolvedCommit } from '@stickybeak/previews';
import * as z from 'zod';
import { sendToRepo } from '../auth/send-to-repo.ts';
import type { RepoAccess } from '../auth/send-to-repo.ts';
import { collectRefNames } from './collect-ref-names.ts';
import { parseRepoName } from './parse-repo-name.ts';

const fullSHA = /^[\da-f]{40}$/iu;
const comparisonSchema = z.object({ status: z.string() });

// The commit that a ref asks for, checked to be in the ref's history when the query names one.
export async function resolveCommit(
  access: RepoAccess,
  query: CommitQuery,
): Promise<ResolvedCommit> {
  const repo = query.repo;
  const newest = parseRepoName(repo) === null ? null : await resolveRef(access, repo, query.ref);

  if (newest === null) {
    return { kind: 'ref-not-found' };
  }

  const commit = query.commit;

  if (commit === undefined) {
    return { kind: 'found', commit: newest };
  }

  if (!fullSHA.test(commit)) {
    return { kind: 'commit-not-in-ref' };
  }

  const answer = await sendToRepo(access, repo, {
    method: 'GET',

    // one commit to a page, because the status is all that is read
    path: `/repos/${repo}/compare/${commit}...${newest}?per_page=1`,
    allow: [404],
  });

  if (answer.status === 404) {
    return { kind: 'commit-not-in-ref' };
  }

  const value: unknown = JSON.parse(answer.text);
  const status = comparisonSchema.parse(value).status;

  return status === 'ahead' || status === 'identical'
    ? { kind: 'found', commit: commit.toLowerCase() }
    : { kind: 'commit-not-in-ref' };
}

const commitSchema = z.object({ sha: z.string() });

// The commit of the first ref that the caller's name has, an annotated tag peeled to its commit.
async function resolveRef(access: RepoAccess, repo: string, ref: string): Promise<string | null> {
  for (const name of collectRefNames(ref)) {
    const path = name.split('/').map((segment) => encodeURIComponent(segment));

    const answer = await sendToRepo(access, repo, {
      method: 'GET',
      path: `/repos/${repo}/commits/${path.join('/')}`,
      allow: [404, 409, 422],
    });

    if (answer.status === 200) {
      const value: unknown = JSON.parse(answer.text);

      return commitSchema.parse(value).sha;
    }
  }

  return null;
}
