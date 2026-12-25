import { createBackgroundWork } from '@zgeoff/std';
import type { BackgroundWork } from '@zgeoff/std';
import { formatErrorName } from '../format-error-name.ts';
import type { PreviewsDependencies } from '../types.ts';
import { createChanges } from './create-changes.ts';
import type { Changes } from './create-changes.ts';
import { createOperations } from './create-operations.ts';
import type { Operations } from './create-operations.ts';

export interface PreviewsContext extends PreviewsDependencies {
  readonly operations: Operations;
  readonly changes: Changes;
  readonly background: BackgroundWork;

  // Whether a head commit has a Compose file, so each one is read once.
  readonly composeFiles: Map<string, boolean>;

  // By preview ID, the list of secrets that a pass gave a machine whose stack doesn't run it yet, so
  // later passes leave that machine alone.
  readonly hostSecrets: Map<string, string>;
}

export function createContext(dependencies: PreviewsDependencies): PreviewsContext {
  return {
    ...dependencies,
    operations: createOperations(),
    changes: createChanges(),
    composeFiles: new Map(),
    hostSecrets: new Map(),
    background: createBackgroundWork({
      clock: dependencies.clock,
      onError: (error, label) => {
        dependencies.log(`${label} failed: ${formatErrorName(error)}`);
      },
    }),
  };
}
