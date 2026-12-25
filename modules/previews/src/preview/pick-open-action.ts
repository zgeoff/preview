import type { Machine, PreviewRecord } from '../types.ts';

export type OpenAction = 'join' | 'deploy' | 'wake' | 'probe';

// What `open` does for a live preview. `probe` means: check the app, and wake it when it is silent.
export function pickOpenAction(record: PreviewRecord, machine: Machine | undefined): OpenAction {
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

  return machine.state === 'asleep' ? 'wake' : 'probe';
}
