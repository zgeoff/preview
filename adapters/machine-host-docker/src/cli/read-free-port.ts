// Below the range that Linux hands to outgoing connections, so a sleeping machine's port stays free.
const firstPort = 20_000;
const portCount = 10_000;
const attempts = 200;

export function readFreePort(taken: ReadonlySet<number>): Promise<number> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const port = firstPort + Math.floor(Math.random() * portCount);

    if (taken.has(port)) {
      continue;
    }

    if (probePort(port)) {
      return Promise.resolve(port);
    }
  }

  throw new Error('found no free port on 127.0.0.1');
}

function probePort(port: number): boolean {
  try {
    const listener = Bun.listen({ hostname: '127.0.0.1', port, socket: { data: () => {} } });

    listener.stop(true);

    return true;
  } catch {
    return false;
  }
}
