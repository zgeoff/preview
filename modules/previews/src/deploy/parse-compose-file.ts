import { isRecord } from '@zgeoff/std';
import * as z from 'zod';
import type { ComposeApp } from '../types.ts';

const extensionSchema = z.strictObject({
  port: z.number().int().min(1).max(65_535).default(8080),
  health: z.string().startsWith('/').default('/'),
});

export type ParsedComposeFile =
  | { kind: 'ok'; app: ComposeApp }
  | { kind: 'invalid'; message: string };

// Reads only what the service checks: `x-preview` and the service names.
export function parseComposeFile(text: string): ParsedComposeFile {
  const root = parseYAML(text);

  if (!isRecord(root)) {
    return { kind: 'invalid', message: 'preview/compose.yaml is not a YAML mapping.' };
  }

  const services = root['services'];

  if (!isRecord(services)) {
    return { kind: 'invalid', message: 'preview/compose.yaml has no services mapping.' };
  }

  const extension = extensionSchema.safeParse(root['x-preview'] ?? {});

  if (!extension.success) {
    return { kind: 'invalid', message: formatExtensionProblem(extension.error.issues) };
  }

  return { kind: 'ok', app: { ...extension.data, services: Object.keys(services) } };
}

function parseYAML(text: string): unknown {
  try {
    return Bun.YAML.parse(text);
  } catch {
    return undefined;
  }
}

const keyProblems: Readonly<Record<string, string>> = {
  port: 'x-preview.port must be a whole number from 1 to 65535.',
  health: "x-preview.health must be a path that starts with '/'.",
};

function formatExtensionProblem(issues: readonly z.core.$ZodIssue[]): string {
  const [issue] = issues;

  if (issue?.code === 'unrecognized_keys') {
    return `x-preview.${issue.keys[0]} is not a known key. It takes port and health.`;
  }

  const key = String(issue?.path[0] ?? '');

  return keyProblems[key] ?? 'x-preview must be a mapping with port and health.';
}
