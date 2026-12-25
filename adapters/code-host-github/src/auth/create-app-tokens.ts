import type { KeyObject } from 'node:crypto';
import type { Clock } from '@zgeoff/std';
import * as z from 'zod';
import type { GitHubClient } from '../client/create-github-client.ts';
import { GitHubError } from '../client/github-error.ts';
import type { RepoName } from '../types.ts';
import { signAppJWT } from './sign-app-jwt.ts';

export interface AppTokens {
  readonly signJWT: () => string;

  // A token that reaches this repo alone. Null when the App is not installed on it.
  readonly readRepoToken: (repo: RepoName) => Promise<string | null>;

  // A token that reads only metadata, to list an installation's repos. Null when GitHub refuses
  // the installation one, as for a suspended one.
  readonly readListToken: (installationID: number) => Promise<string | null>;

  // Forgets a token that GitHub refused.
  readonly removeToken: (token: string) => void;
}

export interface AppTokensDependencies {
  readonly client: GitHubClient;
  readonly clock: Clock;
  readonly appClientID: string;
  readonly privateKey: KeyObject;
}

interface Token {
  readonly token: string;
  readonly expiresAtMs: number;
}

const renewBeforeMs = 5 * 60_000;
const installationSchema = z.object({ id: z.number() });
const tokenSchema = z.object({ token: z.string(), expires_at: z.iso.datetime({ offset: true }) });

export function createAppTokens(dependencies: AppTokensDependencies): AppTokens {
  const client = dependencies.client;

  const tokens = new Map<string, Token>();
  const minting = new Map<string, Promise<Token | null>>();

  const signJWT = () =>
    signAppJWT({
      appClientID: dependencies.appClientID,
      privateKey: dependencies.privateKey,
      nowMs: dependencies.clock.now(),
    });

  const writeToken = async (installationID: number, body: object): Promise<Token> => {
    const minted = await client.read(
      {
        method: 'POST',
        path: `/app/installations/${installationID}/access_tokens`,
        token: signJWT(),
        body,
      },
      tokenSchema,
    );

    return { token: minted.token, expiresAtMs: Date.parse(minted.expires_at) };
  };

  // Calls at once share one mint.
  const readCached = async (key: string, mint: () => Promise<Token>): Promise<string | null> => {
    const held = tokens.get(key);

    if (held !== undefined && dependencies.clock.now() < held.expiresAtMs - renewBeforeMs) {
      return held.token;
    }

    let pending = minting.get(key);

    if (pending === undefined) {
      pending = runMint(mint, () => {
        minting.delete(key);
      });

      minting.set(key, pending);
    }

    const minted = await pending;

    if (minted === null) {
      tokens.delete(key);

      return null;
    }

    tokens.set(key, minted);

    return minted.token;
  };

  return {
    signJWT,
    readRepoToken: (repo) =>
      readCached(`repo ${repo.owner}/${repo.name}`.toLowerCase(), async () => {
        const installation = await client.read(
          {
            method: 'GET',
            path: `/repos/${repo.owner}/${repo.name}/installation`,
            token: signJWT(),
          },
          installationSchema,
        );

        return writeToken(installation.id, {
          repositories: [repo.name],
          permissions: { contents: 'read', pull_requests: 'write' },
        });
      }),
    readListToken: (installationID) =>
      readCached(`list ${installationID}`, () =>
        writeToken(installationID, { permissions: { metadata: 'read' } }),
      ),
    removeToken: (token) => {
      for (const [key, held] of tokens) {
        if (held.token === token) {
          tokens.delete(key);
        }
      }
    },
  };
}

const refusals = new Set([403, 404, 422]);

async function runMint(mint: () => Promise<Token>, settle: () => void): Promise<Token | null> {
  try {
    return await mint();
  } catch (error) {
    if (error instanceof GitHubError && error.status !== null && refusals.has(error.status)) {
      return null;
    }

    throw error;
  } finally {
    settle();
  }
}
