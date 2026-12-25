import { createGitHubCodeHost } from '@stickybeak/code-host-github';
import type { Fetch } from '@stickybeak/code-host-github';
import type { CodeHost } from '@stickybeak/previews';
import type { Clock } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { ServerConfig } from '../types.ts';

export type CreatedCodeHost =
  | { kind: 'ok'; codeHost: CodeHost }
  | { kind: 'refused'; message: string };

// The GitHub adapter that the `github` section asks for. A refusal names the field to fix.
export async function createCodeHost(
  config: ServerConfig,
  fetch: Fetch,
  clock: Clock,
): Promise<CreatedCodeHost> {
  const appKeyFile = config.github.appKeyFile;

  const created = await createGitHubCodeHost({
    appClientID: config.github.appClientID,
    appKeyFile,
    repos: config.repos,
    fetch,
    clock,
  });

  return match(created)
    .returnType<CreatedCodeHost>()
    .with({ kind: 'ok' }, (ok) => ok)
    .with({ kind: 'no-key-file' }, () => ({
      kind: 'refused',
      message: `github.appKeyFile: there is no file at ${appKeyFile}.`,
    }))
    .with({ kind: 'unreadable-key-file' }, () => ({
      kind: 'refused',
      message: `github.appKeyFile: the server can't read ${appKeyFile}. Name a file that it can read.`,
    }))
    .with({ kind: 'not-a-key' }, () => ({
      kind: 'refused',
      message: `github.appKeyFile: ${appKeyFile} holds no RSA private key.`,
    }))
    .exhaustive();
}
