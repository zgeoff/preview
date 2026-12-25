#!/usr/bin/env bun
import pkg from '../package.json' with { type: 'json' };
import { startCLI } from './start-cli.ts';

process.exitCode = await startCLI({
  argv: process.argv.slice(2),
  env: process.env,
  version: pkg.version,
  io: {
    writeStdout: (text) => {
      process.stdout.write(text);
    },
    writeStderr: (text) => {
      process.stderr.write(text);
    },
    readTextFile: (path) => Bun.file(path).text(),
  },
});
