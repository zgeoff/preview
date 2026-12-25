import { ImpzError } from '../impz-error.ts';
import type { ImpzHostContext } from '../types.ts';
import { pickGrantChanges } from './pick-grant-changes.ts';

export interface GrantWrite {
  readonly ref: string;

  // Secret names of the config.
  readonly secrets: readonly string[];
  readonly signal: AbortSignal;
}

// Brings the imp's grants to the named secrets.
export async function writeGrants(
  ctx: ImpzHostContext,
  write: GrantWrite,
  markSent: () => void,
): Promise<void> {
  const wanted = write.secrets.map((name) => {
    const secret = ctx.options.secrets[name];

    if (secret === undefined) {
      throw new ImpzError(`the config defines no secret named ${name}`);
    }

    return secret.impzSecret;
  });

  const callOptions = { signal: write.signal };

  const granted = await ctx.client.grants.listNames({ name: write.ref }, callOptions);

  const changes = pickGrantChanges(granted, wanted);

  // the removals first, because impz refuses two grants for one host
  for (const secret of changes.remove) {
    markSent();

    await ctx.client.grants.remove({ name: write.ref, secret }, callOptions);
  }

  for (const secret of changes.add) {
    markSent();

    await ctx.client.grants.add({ name: write.ref, secret }, callOptions);
  }
}
