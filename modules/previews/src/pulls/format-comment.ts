import { commentMarker } from '../constants.ts';
import type { PreviewRecord } from '../types.ts';

// The text of a pull request's one comment. It names the preview's commit, and drops the link once
// the preview has ended.
export function formatComment(record: PreviewRecord, publicURL: string): string {
  if (record.end !== null) {
    return `${commentMarker}\n**Preview:** ended.`;
  }

  return [
    commentMarker,
    `**Preview:** [open](${publicURL}/open/${record.id}) to run \`${record.commit.slice(0, 7)}\`. A push updates it the next time you`,
    'open it.',
  ].join('\n');
}
