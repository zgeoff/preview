import type { CodeHost } from '@stickybeak/previews';
import * as z from 'zod';
import { readFromRepo, sendToRepo } from '../auth/send-to-repo.ts';
import type { RepoAccess } from '../auth/send-to-repo.ts';

const pullStateSchema = z.object({ state: z.string() });

// Makes the check of whether a pull request is there and open.
export function createPullRequestProbe(access: RepoAccess): CodeHost['isPullRequestOpen'] {
  return async (input) => {
    const readPull = () =>
      readFromRepo(
        access,
        input.repo,
        { method: 'GET', path: `/repos/${input.repo}/pulls/${input.number}`, allow: [404] },
        pullStateSchema,
      );

    const first = await readPull();

    if (first !== null) {
      return first.state === 'open';
    }

    // GitHub answers 404 for a repo the App lost too, so only a list that still reads says that the
    // pull request is gone
    await sendToRepo(access, input.repo, {
      method: 'GET',
      path: `/repos/${input.repo}/pulls?state=open&per_page=1`,
    });

    // access can come back between the 404 and the list, so only a second 404 counts
    const second = await readPull();

    return second?.state === 'open';
  };
}
