import * as z from 'zod';
import { labels } from '../constants.ts';
import { parseList } from './parse-list.ts';

export interface Volume {
  readonly name: string;
  readonly deployment: string;
  readonly machine: string;
  readonly role: string;
  readonly hostPort: number | null;
}

const labelsSchema = z.record(z.string(), z.string()).nullable();
const volumeSchema = z.object({ Name: z.string(), Labels: labelsSchema });
const volumesSchema = z.array(volumeSchema);

// Reads the output of `docker volume inspect`.
export function parseVolumes(text: string): Volume[] {
  return volumesSchema.parse(parseList(text)).map((volume) => {
    const hostPort = volume.Labels?.[labels.hostPort];

    return {
      name: volume.Name,
      deployment: volume.Labels?.[labels.deployment] ?? '',
      machine: volume.Labels?.[labels.machine] ?? '',
      role: volume.Labels?.[labels.volume] ?? '',
      hostPort: hostPort === undefined ? null : Number(hostPort),
    };
  });
}
