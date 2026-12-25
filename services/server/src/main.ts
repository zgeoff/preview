import { parseArgs } from 'node:util';
import { readOptionalText, systemClock } from '@zgeoff/std';
import { parseServerConfig } from './config/parse-server-config.ts';
import { startServer } from './start-server.ts';

const flags = parseArgs({ options: { config: { type: 'string' } }, strict: false }).values;
const path = typeof flags.config === 'string' ? flags.config : null;

await runServer(path);

async function runServer(configPath: string | null): Promise<void> {
  if (configPath === null) {
    writeRefusal('Name the config file with --config <path>.');

    return;
  }

  const text = await readOptionalText(configPath);

  if (text === undefined) {
    writeRefusal(`There is no config file at ${configPath}.`);

    return;
  }

  const parsed = parseServerConfig(text);

  if (parsed.kind === 'invalid') {
    writeRefusal(parsed.message);

    return;
  }

  // no machine host and no code host adapter exists yet
  const started = await startServer({
    config: parsed.config,
    machines: null,
    codeHost: null,
    clock: systemClock,
    log: (message) => {
      process.stdout.write(`${message}\n`);
    },
  });

  if (started.kind === 'refused') {
    writeRefusal(started.message);

    return;
  }

  process.stdout.write(`listening on ${started.server.url}\n`);

  const signalled = Promise.withResolvers<null>();

  const handleSignal = () => {
    signalled.resolve(null);
  };

  process.once('SIGINT', handleSignal);
  process.once('SIGTERM', handleSignal);

  await signalled.promise;

  await started.server.stop();

  process.exit(0);
}

function writeRefusal(message: string): void {
  process.stderr.write(`${message}\n`);

  process.exitCode = 1;
}
