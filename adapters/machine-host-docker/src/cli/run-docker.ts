import { DockerError } from '../docker-error.ts';
import type { SpawnProcess } from '../types.ts';

export interface DockerResult {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export interface DockerCall {
  readonly args: readonly string[];

  // Aborting kills the `docker` process.
  readonly signal: AbortSignal;
}

// Runs one `docker` command to its end, whatever it exits with.
export async function runDocker(spawn: SpawnProcess, call: DockerCall): Promise<DockerResult> {
  call.signal.throwIfAborted();

  const child = spawn({ argv: ['docker', ...call.args] });
  const aborted = Promise.withResolvers<never>();

  const handleAbort = () => {
    child.kill();
    aborted.reject(call.signal.reason);
  };

  call.signal.addEventListener('abort', handleAbort, { once: true });

  try {
    const [exitCode, stdout, stderr] = await Promise.race([
      Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
      ]),
      aborted.promise,
    ]);

    return { exitCode, stdout, stderr };
  } finally {
    call.signal.removeEventListener('abort', handleAbort);
  }
}

// As `runDocker`, and throws a DockerError when the command fails.
export async function runDockerChecked(spawn: SpawnProcess, call: DockerCall): Promise<string> {
  const result = await runDocker(spawn, call);

  if (result.exitCode !== 0) {
    const command = call.args.slice(0, 2).join(' ');

    throw new DockerError(
      `docker ${command} failed: ${result.stderr.trim().slice(-500)}`,
      result.stderr,
    );
  }

  return result.stdout;
}
