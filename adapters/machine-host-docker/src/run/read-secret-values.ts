import { readOptionalText } from '@zgeoff/std';
import type { DockerSecret } from '../types.ts';

// The variables of the named secrets that the config still defines, read at each command so a
// changed value applies to the next one.
export async function readSecretValues(
  defined: Readonly<Record<string, DockerSecret>>,
  names: readonly string[],
): Promise<Record<string, string>> {
  const entries: [string, string][] = [];

  for (const name of names) {
    const secret = Object.hasOwn(defined, name) ? defined[name] : undefined;

    if (secret === undefined) {
      continue;
    }

    const text = await readOptionalText(secret.valueFile);

    if (text === undefined) {
      throw new Error(`there is no value file for the secret ${name}`);
    }

    entries.push([secret.variable, text.replace(/\r?\n$/u, '')]);
  }

  // an assignment would drop a variable named as `__proto__`
  return Object.fromEntries(entries);
}
