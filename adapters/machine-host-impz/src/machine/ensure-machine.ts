import type { Imp } from '@impz/client';
import type { MachineHost, MachineSpec } from '@stickybeak/previews';
import { match } from 'ts-pattern';
import { pickFailure } from '../client/pick-failure.ts';
import { readImp } from '../client/read-imp.ts';
import { toImpzError } from '../client/to-impz-error.ts';
import { withTimeLimit } from '../client/with-time-limit.ts';
import { answerLimitMs } from '../constants.ts';
import { ImpzError } from '../impz-error.ts';
import type { ImpzHostContext } from '../types.ts';
import { buildRef } from './build-ref.ts';
import { createImp } from './create-imp.ts';
import { readMachine } from './read-machine.ts';
import { waitForCreate } from './wait-for-create.ts';
import { waitForDaemon } from './wait-for-daemon.ts';
import { writeGrants } from './write-grants.ts';

export async function ensureMachine(
  ctx: ImpzHostContext,
  spec: MachineSpec,
): ReturnType<MachineHost['ensure']> {
  let isSent = false;

  try {
    return await withTimeLimit(ctx.options.clock, answerLimitMs, async (signal) => {
      const machine = await bringUp({
        ctx,
        spec,
        signal,
        markSent: () => {
          isSent = true;
        },
      });

      return { kind: 'awake' as const, machine };
    });
  } catch (error) {
    // the adapter's own finding, which no retry would change
    if (error instanceof ImpzError) {
      throw error;
    }

    return match(pickFailure(error))
      .returnType<Awaited<ReturnType<MachineHost['ensure']>>>()
      .with({ kind: 'no-room' }, (full) => full)
      .with({ kind: 'no-answer' }, () => {
        if (isSent) {
          return { kind: 'unknown' };
        }

        throw toImpzError(error, ctx.options.token);
      })
      .with({ kind: 'refused' }, () => {
        throw toImpzError(error, ctx.options.token);
      })
      .exhaustive();
  }
}

interface Ensure {
  readonly ctx: ImpzHostContext;
  readonly spec: MachineSpec;
  readonly signal: AbortSignal;

  // Says that the call may now change something, or waits on something that will.
  readonly markSent: () => void;
}

// Makes the imp when it's missing, and brings its port, grants and state to the spec.
async function bringUp(ensure: Ensure) {
  const ctx = ensure.ctx;
  const spec = ensure.spec;
  const signal = ensure.signal;
  const ref = buildRef(ctx.options.project, spec.name);

  const imp = await readBootedImp(ensure, ref);

  if (imp.httpPort !== spec.port) {
    ensure.markSent();

    await ctx.client.imps.update({ name: ref, httpPort: spec.port }, { signal });
  }

  await writeGrants(ctx, { ref, secrets: spec.secrets, signal }, ensure.markSent);

  // waking a running imp changes nothing, and an idle one may have gone to sleep since the read
  ensure.markSent();

  const awake = await ctx.client.imps.wake({ name: ref, restartError: true }, { signal });

  await waitForDaemon(ctx, ref, signal);

  const machine = await readMachine(ctx.client, { ...awake, state: 'running' }, signal);

  return machine;
}

// The imp past its create, made first when there is none.
async function readBootedImp(ensure: Ensure, ref: string): Promise<Imp> {
  const ctx = ensure.ctx;

  const found = await readImp(ctx.client, ref, ensure.signal);

  // the create landed, and a kept key would replay it after someone deletes this imp
  if (found !== null) {
    ctx.retryKeys.delete(ensure.spec.name);
  }

  if (found !== null && found.state !== 'creating') {
    return found;
  }

  ensure.markSent();

  await (found === null
    ? createImp(ctx, ensure.spec, ensure.signal)
    : waitForCreate(ctx, found, ensure.signal));

  const made = await readImp(ctx.client, ref, ensure.signal);

  if (made === null) {
    throw new ImpzError(`impz made no imp named ${ref}`);
  }

  return made;
}
