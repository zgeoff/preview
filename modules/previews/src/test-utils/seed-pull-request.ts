import type { TestPreviews } from './create-test-previews.ts';
import { composeText } from './seed-preview.ts';

// Pushes a commit to pull request 4 and returns its SHA.
export function seedPullRequest(
  ctx: TestPreviews,
  files?: Readonly<Record<string, string>>,
): string {
  const headCommit = ctx.codeHost.addCommit({
    repo: 'acme/greenhouse',
    ref: 'seedlings',
    files: files ?? { 'preview/compose.yaml': composeText },
  });

  ctx.codeHost.openPullRequest('acme/greenhouse', { number: 4, headCommit });

  return headCommit;
}
