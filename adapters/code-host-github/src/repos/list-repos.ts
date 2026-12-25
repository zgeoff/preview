import { findRepoName } from '@stickybeak/previews';
import type { RepoConfig } from '@stickybeak/previews';
import * as z from 'zod';
import type { RepoAccess } from '../auth/send-to-repo.ts';
import { parseRepoName } from './parse-repo-name.ts';

// The repos the App is installed on that the config allows.
export async function listRepos(
  access: RepoAccess,
  allowed: readonly RepoConfig[],
): Promise<string[]> {
  const names = allowed.map((repo) => repo.name);
  const owners = names.filter((name) => name.endsWith('/*')).map((name) => name.slice(0, -2));

  const wildcardOwners = new Set(owners.map((owner) => owner.toLowerCase()));

  const exact = names.filter(
    (name) =>
      !name.endsWith('/*') && !wildcardOwners.has(name.slice(0, name.indexOf('/')).toLowerCase()),
  );

  const found: string[] = [];

  // a repo's own token says that the App is installed on it, and a cached one costs no request
  for (const repo of exact) {
    const name = parseRepoName(repo);
    const token = name === null ? null : await access.tokens.readRepoToken(name);

    if (token !== null) {
      found.push(repo);
    }
  }

  if (owners.length === 0) {
    return found;
  }

  const installed = await listOwnerRepos(access, owners);

  // under the one spelling that a delivery's repo gets too, so no repo is read under two
  const listed = installed.flatMap((repo) => findRepoName(allowed, repo) ?? []);

  return [...found, ...listed];
}

const accountSchema = z.object({ login: z.string() });
const installationSchema = z.object({ id: z.number(), account: accountSchema.nullable() });
const installationsSchema = z.array(installationSchema);
const repoSchema = z.object({ name: z.string(), owner: accountSchema });
const installationReposSchema = z.object({ repositories: z.array(repoSchema) });

// Every repo of each owner that the App is installed on.
async function listOwnerRepos(access: RepoAccess, owners: readonly string[]): Promise<string[]> {
  const token = access.tokens.signJWT();

  const pages = await access.client.readPages(
    { method: 'GET', path: '/app/installations', token },
    installationsSchema,
  );

  const installations = pages.flat();
  const found: string[] = [];

  for (const owner of owners) {
    const installation = installations.find(
      (candidate) => candidate.account?.login.toLowerCase() === owner.toLowerCase(),
    );

    const listToken =
      installation === undefined ? null : await access.tokens.readListToken(installation.id);

    if (listToken === null) {
      continue;
    }

    const lists = await access.client.readPages(
      { method: 'GET', path: '/installation/repositories', token: listToken },
      installationReposSchema,
    );

    const repos = lists
      .flatMap((list) => list.repositories)
      .filter((repo) => repo.owner.login.toLowerCase() === owner.toLowerCase())
      .map((repo) => `${owner}/${repo.name}`);

    found.push(...repos);
  }

  return found;
}
