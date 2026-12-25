import type { CodeHost } from '@stickybeak/previews';
import * as z from 'zod';
import { readFromRepo } from '../auth/send-to-repo.ts';
import type { RepoAccess } from '../auth/send-to-repo.ts';

const pullStateSchema = z.object({ state: z.string() });

// Makes the check of whether a pull request is there and open.
export function createPullRequestProbe(access: RepoAccess): CodeHost['isPullRequestOpen'] {
  return async (input) => {
    const pull = await readFromRepo(
      access,
      input.repo,
      { method: 'GET', path: `/repos/${input.repo}/pulls/${input.number}`, allow: [404] },
      pullStateSchema,
    );

    return pull?.state === 'open';
  };
}
