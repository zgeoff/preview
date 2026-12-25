import type { Machine, PreviewRecord } from '../types.ts';

export type OpenAction = 'join' | 'deploy' | 'wake' | 'probe';

// What `open` does for a live preview. `probe` means: check the app, and wake it when it is silent.
// A stack whose secrets changed is woken even while it runs, because a wake applies them.
export function pickOpenAction(
  record: PreviewRecord,
  machine: Machine | undefined,
  hasNewSecrets: boolean,
): OpenAction {
  if (record.work !== null) {
    return 'join';
  }

  const failure = record.failure?.commit === record.commit ? record.failure : null;

  if (failure !== null) {
    return failure.step === 'wake' && machine !== undefined ? 'wake' : 'deploy';
  }

  if (record.stackCommit !== record.commit || machine === undefined) {
    return 'deploy';
  }

  return machine.state === 'asleep' || hasNewSecrets ? 'wake' : 'probe';
}
