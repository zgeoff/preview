import { formatErrorName } from '@stickybeak/previews';

export interface ListenerOptions {
  // A host and a port, such as `127.0.0.1:8417`.
  readonly listen: string;
  readonly handle: (request: Request) => Promise<Response>;
  readonly log: (message: string) => void;
}

// Serves HTTP on the address. Throws when it can't listen there.
export function startListener(options: ListenerOptions): Bun.Server<unknown> {
  const separator = options.listen.lastIndexOf(':');

  return Bun.serve({
    hostname: options.listen.slice(0, separator).replaceAll(/[[\]]/gu, ''),
    port: Number(options.listen.slice(separator + 1)),
    fetch: (request, server) => {
      // a wait, a command and a followed log each stay quiet longer than Bun's idle timeout, and
      // a webhook's body has a limit of its own
      server.timeout(request, 0);

      return options.handle(request);
    },

    // Bun's own handler prints the whole error, which can carry a command's output
    error: (error) => {
      options.log(`a request failed: ${formatErrorName(error)}`);

      return new Response('Internal error', { status: 500 });
    },
  });
}
