import type { PreviewsContext } from '../core/create-context.ts';
import { formatErrorName } from '../format-error-name.ts';
import type { PreviewRecord } from '../types.ts';
import { hasChangedSecrets } from './has-changed-secrets.ts';

// Stops a machine whose stack may still hold a value that the config took away, after a deploy or a
// wake failed to replace it. The app's URL then reaches nothing.
export async function sleepStaleMachine(
  ctx: PreviewsContext,
  record: PreviewRecord,
): Promise<void> {
  if (!hasChangedSecrets(ctx.config.repos, record)) {
    return;
  }

  try {
    const slept = await ctx.machines.sleep(record.machineName);

    if (slept.kind === 'asleep') {
      return;
    }

    ctx.log(`could not sleep ${record.machineName}: ${slept.reason}`);
  } catch (error) {
    ctx.log(`could not sleep ${record.machineName}: ${formatErrorName(error)}`);
  }

  // so a later pass over changed secrets tries this machine again
  ctx.hostSecrets.delete(record.id);
}
