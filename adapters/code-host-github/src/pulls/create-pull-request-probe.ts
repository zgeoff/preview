import type { CodeHost } from '@stickybeak/previews';
import * as z from 'zod';
import { readFromRepo, sendToRepo } from '../auth/send-to-repo.ts';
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

    if (pull !== null) {
      return pull.state === 'open';
    }

    // GitHub answers 404 for a repo the App lost too, so only a list that still reads says that the
    // pull request is gone
    await sendToRepo(access, input.repo, {
      method: 'GET',
      path: `/repos/${input.repo}/pulls?state=open&per_page=1`,
    });

    return false;
  };
}
