import type * as z from 'zod';
import type {
  createInputSchema,
  deployStepSchema,
  errorItems,
  logLineSchema,
  logsInputSchema,
  previewSchema,
  previewStatusSchema,
  runResultSchema,
} from './constants.ts';

export type Preview = z.infer<typeof previewSchema>;

export type PreviewStatus = z.infer<typeof previewStatusSchema>;

export type DeployStep = z.infer<typeof deployStepSchema>;

export type LogLine = z.infer<typeof logLineSchema>;

export type RunResult = z.infer<typeof runResultSchema>;

export type CreatePreview = z.infer<typeof createInputSchema>;

export type ReadLogs = z.infer<typeof logsInputSchema>;

export type ErrorKind = keyof typeof errorItems;
