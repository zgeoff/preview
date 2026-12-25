import { expect } from 'bun:test';
import type { MachineHost, MachineSpec, RunningCommand } from '../types.ts';

export interface MachineHostHarness {
  // A host with no machines.
  readonly machines: MachineHost;
  readonly spec: MachineSpec;
}

// The tests that every machine host passes.
export const machineHostContract: readonly (readonly [
  string,
  (setup: () => Promise<MachineHostHarness>) => Promise<void>,
])[] = [
  [
    'makes one machine when ensured twice',
    async (setup) => {
      const ctx = await setup();
      const first = await ctx.machines.ensure(ctx.spec);
      const second = await ctx.machines.ensure(ctx.spec);
      const listed = await ctx.machines.list();

      expect({ first: first.kind, second, listed }).toStrictEqual({
        first: 'awake',
        second: first,
        listed: [expect.objectContaining({ name: ctx.spec.name, state: 'awake' })],
      });
    },
  ],

  [
    'keeps the URL and reads asleep after a sleep',
    async (setup) => {
      const ctx = await setup();

      await ctx.machines.ensure(ctx.spec);

      const [before] = await ctx.machines.list();

      await ctx.machines.sleep(ctx.spec.name);
      await ctx.machines.sleep(ctx.spec.name);

      const [after] = await ctx.machines.list();

      expect({ state: after?.state, url: after?.url }).toStrictEqual({
        state: 'asleep',
        url: before?.url,
      });
    },
  ],

  [
    'puts a held machine to sleep when asked',
    async (setup) => {
      const ctx = await setup();

      await ctx.machines.ensure(ctx.spec);
      await ctx.machines.hold(ctx.spec.name, 600_000);

      const slept = await ctx.machines.sleep(ctx.spec.name);

      expect(slept).toStrictEqual({ kind: 'asleep' });
    },
  ],

  [
    'answers a hold on a machine that is gone',
    async (setup) => {
      const ctx = await setup();

      await ctx.machines.hold(ctx.spec.name, 600_000);

      const listed = await ctx.machines.list();

      expect(listed).toStrictEqual([]);
    },
  ],

  [
    'removes a machine, also a second time',
    async (setup) => {
      const ctx = await setup();

      await ctx.machines.ensure(ctx.spec);
      await ctx.machines.remove(ctx.spec.name);
      await ctx.machines.remove(ctx.spec.name);

      const listed = await ctx.machines.list();

      expect(listed).toStrictEqual([]);
    },
  ],

  [
    'runs a command and streams its output',
    async (setup) => {
      const ctx = await setup();

      await ctx.machines.ensure(ctx.spec);

      const running = await ctx.machines.run(ctx.spec.name, { argv: ['echo', 'hello'] });
      const read = await readRunning(running);

      expect(read).toStrictEqual({ output: 'hello\n', exitCode: 0 });
    },
  ],

  [
    'gives no exit code to a command that the caller stopped',
    async (setup) => {
      const ctx = await setup();

      const stop = new AbortController();

      await ctx.machines.ensure(ctx.spec);

      stop.abort();

      const running = await ctx.machines.run(ctx.spec.name, {
        argv: ['sleep', '60'],
        signal: stop.signal,
      });

      const exitCode = running.kind === 'started' ? await running.exitCode : 0;

      expect(exitCode).toBeNull();
    },
  ],

  [
    'finds no machine to run a command in once removed',
    async (setup) => {
      const ctx = await setup();
      const running = await ctx.machines.run(ctx.spec.name, { argv: ['true'] });

      expect(running).toStrictEqual({ kind: 'not-found' });
    },
  ],
];

async function readRunning(running: RunningCommand | { kind: 'not-found' }) {
  if (running.kind === 'not-found') {
    return running;
  }

  const chunks: Uint8Array[] = [];

  for await (const chunk of running.output) {
    chunks.push(chunk.bytes);
  }

  const output = await new Blob(chunks).text();

  const exitCode = await running.exitCode;

  return { output, exitCode };
}
