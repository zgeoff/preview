import { test } from 'bun:test';
import { codeHostContract } from './code-host-contract.ts';
import { createFakeCodeHost } from './create-fake-code-host.ts';

test.each(codeHostContract)('it %s', async (_name, check) => {
  await check(() => {
    const codeHost = createFakeCodeHost();
    const repo = 'acme/greenhouse';
    const files = { 'preview/compose.yaml': 'services: {}' };
    const earlier = codeHost.addCommit({ repo, ref: 'main', files });
    const newest = codeHost.addCommit({ repo, ref: 'main', files });
    const elsewhere = codeHost.addCommit({ repo, ref: 'seedlings', files });

    codeHost.openPullRequest(repo, { number: 4, headCommit: elsewhere });

    return Promise.resolve({ codeHost, repo, earlier, newest, elsewhere, pullRequest: 4 });
  });
});
