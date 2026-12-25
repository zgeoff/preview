import type { Preview } from '@stickybeak/contract';
import type { PreviewsContext } from '../core/create-context.ts';
import type { Machine, PreviewRecord } from '../types.ts';
import { buildPreview } from './build-preview.ts';

// A record as a caller sees it, with what the machine host says about its machine now.
export async function readPreviewView(
  ctx: PreviewsContext,
  record: PreviewRecord,
): Promise<Preview> {
  const machines = await ctx.machines.list();

  return buildRecordView(ctx, record, machines);
}

export function buildRecordView(
  ctx: PreviewsContext,
  record: PreviewRecord,
  machines: readonly Machine[],
): Preview {
  const machine = machines.find((candidate) => candidate.name === record.machineName);
  const isWaking = ctx.operations.find(record.id)?.kind === 'wake';

  return buildPreview({ record, machine, isWaking }, ctx.config.publicURL);
}
