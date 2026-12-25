import { commentMarker } from '@stickybeak/previews';
import type { CodeHost } from '@stickybeak/previews';
import * as z from 'zod';
import { runWithRepoToken, sendToRepo } from '../auth/send-to-repo.ts';
import type { RepoAccess } from '../auth/send-to-repo.ts';

const appSchema = z.object({ slug: z.string() });
const userSchema = z.object({ login: z.string(), type: z.string() });

const commentSchema = z.object({
  id: z.number(),
  body: z.string().nullish(),
  user: userSchema.nullable(),
});

const commentsSchema = z.array(commentSchema);

// Edits the comment that this App wrote and that holds the marker, or posts one.
export function createCommentWriter(access: RepoAccess): CodeHost['writeComment'] {
  let botLogin: string | null = null;

  const readBotLogin = async () => {
    if (botLogin === null) {
      const token = access.tokens.signJWT();

      const app = await access.client.read({ method: 'GET', path: '/app', token }, appSchema);

      botLogin = `${app.slug}[bot]`;
    }

    return botLogin;
  };

  return async (input) => {
    const path = `/repos/${input.repo}/issues`;

    const login = await readBotLogin();

    const pages = await runWithRepoToken(access, input.repo, (token) =>
      access.client.readPages(
        { method: 'GET', path: `${path}/${input.pullRequest}/comments`, token },
        commentsSchema,
      ),
    );

    const own = pages
      .flat()
      .find(
        (comment) =>
          comment.user?.type === 'Bot' &&
          comment.user.login === login &&
          comment.body?.includes(commentMarker) === true,
      );

    await sendToRepo(access, input.repo, {
      ...(own === undefined
        ? { method: 'POST', path: `${path}/${input.pullRequest}/comments` }
        : { method: 'PATCH', path: `${path}/comments/${own.id}` }),
      body: { body: input.body },
    });
  };
}
