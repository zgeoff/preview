import { join } from 'node:path';
import { createFakeClock } from '@zgeoff/testing/clock';
import type { FakeClock } from '@zgeoff/testing/clock';
import { createTempDir } from '@zgeoff/testing/fs';
import { createFakeGitHub } from '@zgeoff/testing/github';
import type { FakeGitHub, FakeGitHubOptions } from '@zgeoff/testing/github';
import { network } from './network.ts';

export interface TestApp {
  readonly github: FakeGitHub;
  readonly clock: FakeClock;
  readonly appClientID: string;
  readonly appID: number;
  readonly appKeyFile: string;

  // The adapter's `fetch`, which the fake answers.
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
}

// A fake GitHub on a fake clock, with an App installed on every repo of `acme` with the
// permissions that the guide gives it.
export async function createTestApp(
  options: Pick<FakeGitHubOptions, 'maxPageSize'> = {},
): Promise<TestApp> {
  const clock = createFakeClock({ startMs: Date.parse('2026-01-05T09:00:00.000Z') });
  const github = createFakeGitHub({ clock, ...options });

  network.use(...github.handlers);

  const app = github.apps.seed({ clientID: 'Iv1.kiln', slug: 'stickybeak-kiln' });

  github.installations.seed({
    appID: app.id,
    account: 'acme',
    permissions: { contents: 'read', pull_requests: 'write' },
  });

  const appKeyFile = join(createTempDir('app-key').path, 'app.pem');

  await Bun.write(appKeyFile, app.privateKey);

  return {
    github,
    clock,
    appClientID: app.clientID,
    appID: app.id,
    appKeyFile,
    fetch: (url, init) => fetch(url, init),
  };
}
