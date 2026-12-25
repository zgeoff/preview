import { composeFilePath } from '../constants.ts';
import type { PreviewsContext } from '../core/create-context.ts';
import { formatErrorName } from '../format-error-name.ts';
import type { CommitQuery, PreviewError } from '../types.ts';

export type DeployCommit = { kind: 'found'; commit: string } | PreviewError;

const fullSHA = /^[\da-f]{40}$/iu;

// The commit that a ref asks to deploy, checked to be in the ref's history and to hold a Compose
// file. A SHA is no ref, because GitHub serves a fork's commits through the parent repo.
export async function resolveDeployCommit(
  ctx: PreviewsContext,
  query: CommitQuery,
): Promise<DeployCommit> {
  if (fullSHA.test(query.ref)) {
    return { kind: 'ref-not-found', ref: query.ref };
  }

  try {
    const resolved = await ctx.codeHost.resolveCommit({
      repo: query.repo,
      ref: query.ref,
      commit: query.commit,
    });

    if (resolved.kind === 'ref-not-found') {
      return { kind: 'ref-not-found', ref: query.ref };
    }

    if (resolved.kind === 'commit-not-in-ref') {
      return { kind: 'commit-not-in-ref', commit: query.commit ?? '', ref: query.ref };
    }

    const file = await ctx.codeHost.readFile({
      repo: query.repo,
      commit: resolved.commit,
      path: composeFilePath,
    });

    return file === null ? { kind: 'compose-file-missing', commit: resolved.commit } : resolved;
  } catch (error) {
    ctx.log(`GitHub did not answer for ${query.repo}: ${formatErrorName(error)}`);

    return { kind: 'github-unavailable' };
  }
}
