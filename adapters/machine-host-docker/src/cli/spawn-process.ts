import type { ProcessInput, ProcessSpec, RunningProcess } from '../types.ts';

export function spawnProcess(spec: ProcessSpec): RunningProcess {
  const child = Bun.spawn([...spec.argv], {
    env: { ...process.env, ...spec.env },
    stdin: spec.hasStdin === true ? 'pipe' : 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  });

  const exited = async () => {
    const code = await child.exited;

    return child.signalCode === null ? code : null;
  };

  return {
    stdin: spec.hasStdin === true ? wrapInput(child.stdin) : null,
    stdout: child.stdout,
    stderr: child.stderr,
    exited: exited(),
    kill: () => {
      child.kill('SIGKILL');
    },
  };
}

function wrapInput(sink: Bun.FileSink | number | undefined): ProcessInput | null {
  if (sink === undefined || typeof sink === 'number') {
    return null;
  }

  return {
    write: async (bytes) => {
      // together, because a write to a full pipe settles only once the flush drains it
      await Promise.all([sink.write(bytes), sink.flush()]);
    },
    close: async () => {
      await sink.end();
    },
  };
}
