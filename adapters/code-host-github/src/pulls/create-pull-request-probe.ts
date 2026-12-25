import type { CodeHost } from '@stickybeak/previews';
import * as z from 'zod';
import { sendToRepo } from '../auth/send-to-repo.ts';
import type { RepoAccess } from '../auth/send-to-repo.ts';

const pullStateSchema = z.object({ state: z.string() });

// Makes the check of whether a pull request is there and open.
export function createPullRequestProbe(access: RepoAccess): CodeHost['isPullRequestOpen'] {
  return async (input) => {
    const answer = await sendToRepo(access, input.repo, {
      method: 'GET',
      path: `/repos/${input.repo}/pulls/${input.number}`,
      allow: [404],
    });

    if (answer.status === 404) {
      return false;
    }

    const value: unknown = JSON.parse(answer.text);

    return pullStateSchema.parse(value).state === 'open';
  };
}
