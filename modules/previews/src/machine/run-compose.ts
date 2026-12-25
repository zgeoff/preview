import { composeFilePath, sourceFolder } from '../constants.ts';
import type { MachineCommand, MachineHost, OutputChunk } from '../types.ts';

export interface ComposeCommand {
  readonly machineName: string;
  readonly args: readonly string[];
  readonly url: string;
  readonly commit: string;
  readonly signal: AbortSignal;
  readonly onChunk?: (chunk: OutputChunk) => Promise<void> | void;
}

// Runs one Compose command in a machine. The exit code is null when the caller stopped the command,
// its connection dropped, or the machine is gone.
export async function runCompose(
  machines: MachineHost,
  command: ComposeCommand,
): Promise<number | null> {
  const exitCode = await runMachineCommand(
    machines,
    command.machineName,
    buildComposeCommand(command),
    command.onChunk,
  );

  return exitCode;
}

export function buildComposeCommand(
  command: Pick<ComposeCommand, 'args' | 'url' | 'commit' | 'signal'>,
): MachineCommand {
  return {
    argv: [
      'docker',
      'compose',
      '--project-name',
      'preview',
      '--file',
      `${sourceFolder}/${composeFilePath}`,
      ...command.args,
    ],
    env: { PREVIEW_URL: command.url.replace(/\/+$/u, ''), PREVIEW_COMMIT: command.commit },
    signal: command.signal,
  };
}

export async function runMachineCommand(
  machines: MachineHost,
  name: string,
  command: MachineCommand,
  onChunk?: (chunk: OutputChunk) => Promise<void> | void,
): Promise<number | null> {
  const running = await machines.run(name, command);

  if (running.kind === 'not-found') {
    return null;
  }

  for await (const chunk of running.output) {
    await onChunk?.(chunk);
  }

  const exitCode = await running.exitCode;

  return exitCode;
}
