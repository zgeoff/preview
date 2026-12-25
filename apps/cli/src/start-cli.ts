import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import type { contract } from '@stickybeak/contract';
import { runContractCLI } from '@zgeoff/orpc-cli';
import type { CLIIO, ExitCode } from '@zgeoff/orpc-cli';
import { createCLIConfig } from './create-cli-config.ts';

export interface CLIOptions {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly version: string;
  readonly io: CLIIO;
}

// Runs one command line against the server that `STICKYBEAK_URL` names, with the token from
// `STICKYBEAK_TOKEN` or from the file `STICKYBEAK_TOKEN_FILE` names.
export async function startCLI(options: CLIOptions): Promise<ExitCode> {
  const url = options.env['STICKYBEAK_URL'] ?? '';

  // help and the version need no server
  if (!URL.canParse(url) && !isHelpRequest(options.argv)) {
    return writeUsageRefusal(
      options,
      "Set STICKYBEAK_URL to the server's address, such as http://127.0.0.1:8417.",
    );
  }

  const tokenFile = options.env['STICKYBEAK_TOKEN_FILE'];
  let token = options.env['STICKYBEAK_TOKEN'];

  if (token === undefined && tokenFile !== undefined && !isHelpRequest(options.argv)) {
    try {
      const text = await options.io.readTextFile(tokenFile);

      token = text.trim();
    } catch {
      return writeUsageRefusal(options, `STICKYBEAK_TOKEN_FILE: cannot read ${tokenFile}.`);
    }
  }

  const link = new RPCLink({
    origin: URL.canParse(url) ? new URL(url).origin : 'http://127.0.0.1:8417',
    url: '/rpc',
    headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
  });

  const client: ContractRouterClient<typeof contract> = createORPCClient(link);

  return runContractCLI({
    ...createCLIConfig(options.io.writeStdout),
    version: options.version,
    argv: options.argv,
    client,
    io: options.io,
  });
}

const helpFlags = new Set(['--help', '-h', '--version', '-v']);

function isHelpRequest(argv: readonly string[]): boolean {
  const terminator = argv.indexOf('--');
  const words = terminator === -1 ? argv : argv.slice(0, terminator);

  return words.length === 0 || words.some((word) => helpFlags.has(word));
}

// The same shape as the refusal of a bad command line.
function writeUsageRefusal(options: CLIOptions, message: string): ExitCode {
  const text = options.argv.includes('--human')
    ? message
    : JSON.stringify({ error: { kind: 'usage', message } });

  options.io.writeStderr(`${text}\n`);

  return 2;
}
