import { mkdtempSync, rmSync } from 'node:fs';
import { createConnection, createServer } from 'node:net';
import type { Socket } from 'node:net';
import { join } from 'node:path';

export interface DockerProxy {
  // The value of `DOCKER_HOST` that reaches Docker through the proxy.
  readonly host: string;

  // Drops every open connection. Later ones go through.
  readonly cut: () => void;
  readonly stop: () => void;
}

// Passes each connection on to this computer's Docker daemon, until a test cuts it.
export async function startDockerProxy(): Promise<DockerProxy> {
  // straight under /tmp, because a socket's path has room for about 100 characters
  const folder = mkdtempSync('/tmp/docker-proxy-');
  const path = join(folder, 'docker.sock');

  const open = new Set<Socket>();

  // `docker exec` closes its half of a connection and reads on
  const server = createServer({ allowHalfOpen: true }, (client) => {
    const daemon = createConnection({ path: '/var/run/docker.sock', allowHalfOpen: true });

    for (const socket of [client, daemon]) {
      open.add(socket);

      // a cut connection may report an error, which the test caused
      socket.on('error', () => {});

      socket.on('close', () => {
        open.delete(socket);
      });
    }

    client.pipe(daemon);
    daemon.pipe(client);
  });

  const listening = Promise.withResolvers<null>();

  server.listen(path, () => {
    listening.resolve(null);
  });

  await listening.promise;

  const cut = () => {
    for (const socket of open) {
      socket.destroy();
    }
  };

  return {
    host: `unix://${path}`,
    cut,
    stop: () => {
      cut();

      server.close();

      rmSync(folder, { recursive: true, force: true });
    },
  };
}
