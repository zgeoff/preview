import * as z from 'zod';
import { labels } from '../constants.ts';
import { parseList } from './parse-list.ts';

export interface Container {
  readonly id: string;
  readonly machine: string;
  readonly isRunning: boolean;
  readonly status: string;
  readonly startedAt: string;
  readonly port: number;
  readonly secrets: readonly string[];
}

const labelsSchema = z.record(z.string(), z.string()).nullable();
const stateSchema = z.object({ Status: z.string(), StartedAt: z.string() });
const configSchema = z.object({ Labels: labelsSchema });
const containerSchema = z.object({ Id: z.string(), State: stateSchema, Config: configSchema });
const containersSchema = z.array(containerSchema);
const secretNamesSchema = z.array(z.string());

// Reads the output of `docker container inspect`.
export function parseContainers(text: string): Container[] {
  return containersSchema.parse(parseList(text)).map((container) => {
    const own = container.Config.Labels ?? {};

    return {
      id: container.Id,
      machine: own[labels.machine] ?? '',
      isRunning: container.State.Status === 'running',
      status: container.State.Status,
      startedAt: container.State.StartedAt,
      port: Number(own[labels.port]),
      secrets: secretNamesSchema.parse(JSON.parse(own[labels.secrets] ?? '[]')),
    };
  });
}
