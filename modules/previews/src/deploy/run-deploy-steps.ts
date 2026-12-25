import type { DeployStep } from '@stickybeak/contract';
import {
  buildLimitMs,
  composeFilePath,
  healthLimitMs,
  queueLimitMs,
  sourceFolder,
  sourceTarFlags,
} from '../constants.ts';
import type { PreviewsContext } from '../core/create-context.ts';
import { createDeadline } from '../core/create-deadline.ts';
import { findRepoConfig } from '../find-repo-config.ts';
import { runCompose, runMachineCommand } from '../machine/run-compose.ts';
import { runEnsureWithRoom } from '../machine/run-ensure-with-room.ts';
import { waitForHealth } from '../machine/wait-for-health.ts';
import { createLineSplitter } from '../service/create-line-splitter.ts';
import type { ComposeApp, DeployWork, Machine, PreviewPatch, PreviewRecord } from '../types.ts';
import { parseComposeFile } from './parse-compose-file.ts';

export type StepsOutcome =
  | { kind: 'ok' }
  | { kind: 'failed'; step: DeployStep; message: string }
  | { kind: 'interrupted'; step: DeployStep; message: string }
  | { kind: 'stopped' };

export interface Deploy {
  readonly id: string;
  readonly work: DeployWork;
  readonly signal: AbortSignal;
}

interface Run extends Deploy {
  readonly ctx: PreviewsContext;
  repo: string;
  step: DeployStep;
  work: DeployWork;
}

// Runs one attempt of a deploy, from its first step.
export async function runDeploySteps(ctx: PreviewsContext, deploy: Deploy): Promise<StepsOutcome> {
  const run: Run = { ...deploy, ctx, repo: '', step: 'read-compose' };

  try {
    const outcome = await runSteps(run);

    return deploy.signal.aborted ? { kind: 'stopped' } : outcome;
  } catch (error) {
    return deploy.signal.aborted
      ? { kind: 'stopped' }
      : { kind: 'interrupted', step: run.step, message: String(error) };
  }
}

async function runSteps(run: Run): Promise<StepsOutcome> {
  const record = await writeStep(run, 'read-compose', {});

  if (record === null) {
    return { kind: 'stopped' };
  }

  run.repo = record.repo;

  await run.ctx.store.clearBuildLog(run.id);

  const text = await run.ctx.codeHost.readFile({
    repo: record.repo,
    commit: run.work.commit,
    path: composeFilePath,
  });

  if (text === null) {
    return buildFailure(run, `The commit has no ${composeFilePath}.`);
  }

  const parsed = parseComposeFile(text);

  if (parsed.kind === 'invalid') {
    return buildFailure(run, parsed.message);
  }

  return runMachineSteps(run, parsed.app);
}

// Saves the deploy's commit, step and interruption before the step runs. Null once the preview
// has ended.
async function writeStep(
  run: Run,
  step: DeployStep,
  patch: PreviewPatch,
): Promise<PreviewRecord | null> {
  run.signal.throwIfAborted();

  run.step = step;
  run.work = { ...run.work, step };

  const record = await run.ctx.store.update(run.id, { ...patch, work: run.work });

  run.ctx.changes.notify(run.id);

  return record;
}

function buildFailure(run: Run, message: string): StepsOutcome {
  return { kind: 'failed', step: run.step, message };
}

async function runMachineSteps(run: Run, app: ComposeApp): Promise<StepsOutcome> {
  const record = await writeStep(run, 'start-machine', {});

  if (record === null) {
    return { kind: 'stopped' };
  }

  const secrets = findRepoConfig(run.ctx.config.repos, record.repo)?.secrets ?? [];

  const ensured = await runEnsureWithRoom(run.ctx, {
    spec: { name: record.machineName, port: app.port, secrets },
    signal: run.signal,
    deadlineMs: run.work.queuedAtMs + queueLimitMs,
    onFull: async () => {
      await writePhase(run, 'queued');
    },
  });

  if (ensured.kind === 'stopped') {
    return ensured;
  }

  if (ensured.kind === 'no-room') {
    const message =
      ensured.of === 'disk'
        ? 'The machine host has no disk left. End a preview to free some.'
        : 'The machine host had no room for 15 minutes.';

    return buildFailure(run, message);
  }

  if (ensured.kind === 'late') {
    return buildFailure(run, 'The deploy had no machine after 15 minutes in the queue.');
  }

  if (ensured.kind === 'unknown') {
    return buildFailure(run, 'The machine host did not say whether it made a machine.');
  }

  await writePhase(run, 'building');

  return runSourceStep(run, app, ensured.machine);
}

async function writePhase(run: Run, phase: DeployWork['phase']): Promise<void> {
  run.work = { ...run.work, phase };

  await run.ctx.store.update(run.id, { work: run.work });

  run.ctx.changes.notify(run.id);
}

// Replaces the source folder whole, so it never holds half a commit.
const unpackScript = [
  `rm -rf ${sourceFolder}.next`,
  `mkdir -p ${sourceFolder}.next`,
  `tar ${sourceTarFlags.join(' ')} -C ${sourceFolder}.next`,
  `rm -rf ${sourceFolder}`,
  `mv ${sourceFolder}.next ${sourceFolder}`,
].join(' && ');

async function runSourceStep(run: Run, app: ComposeApp, machine: Machine): Promise<StepsOutcome> {
  const record = await writeStep(run, 'send-source', { stackCommit: null, isBuilt: false });

  if (record === null) {
    return { kind: 'stopped' };
  }

  if (record.composeCommit !== null) {
    const downCode = await runCompose(run.ctx.machines, {
      machineName: record.machineName,
      args: ['down', '--volumes', '--remove-orphans'],
      url: machine.url,
      commit: record.composeCommit,
      signal: run.signal,
    });

    if (downCode !== 0) {
      return buildExitFailure(run, downCode, 'Could not take down the last stack');
    }

    // saved before the source folder is replaced, because a retry can't take the stack down once
    // that folder is gone
    await run.ctx.store.update(run.id, { composeCommit: null });
  }

  const source = await run.ctx.codeHost.readSource({ repo: record.repo, commit: run.work.commit });

  const unpackCode = await runMachineCommand(run.ctx.machines, record.machineName, {
    argv: ['sh', '-c', unpackScript],
    stdin: source,
    signal: run.signal,
  });

  if (unpackCode !== 0) {
    return buildExitFailure(run, unpackCode, "Could not unpack the commit's files");
  }

  return runBuildStep(run, app, machine);
}

// A command with no exit code was cut off, which the deploy retries once.
function buildExitFailure(run: Run, exitCode: number | null, problem: string): StepsOutcome {
  return exitCode === null
    ? { kind: 'interrupted', step: run.step, message: `${problem}: the command was cut off.` }
    : buildFailure(run, `${problem}, with exit code ${exitCode}.`);
}

async function runBuildStep(run: Run, app: ComposeApp, machine: Machine): Promise<StepsOutcome> {
  const record = await writeStep(run, 'build', { app, composeCommit: run.work.commit });

  if (record === null) {
    return { kind: 'stopped' };
  }

  const deadline = createDeadline(run.ctx.clock, buildLimitMs, run.signal);
  const splitter = createLineSplitter();

  const writeLines = async (lines: readonly string[]) => {
    const atMs = run.ctx.clock.now();

    await run.ctx.store.appendBuildLog(
      run.id,
      lines.map((text) => ({ atMs, text })),
    );

    run.ctx.changes.notify(run.id);
  };

  const exitCode = await runCompose(run.ctx.machines, {
    machineName: record.machineName,
    args: ['up', '--detach', '--build', '--wait'],
    url: machine.url,
    commit: run.work.commit,
    signal: deadline.signal,
    onChunk: async (chunk) => {
      const lines = splitter.push(chunk);

      await writeLines(lines);
    },
  });

  deadline.cancel();

  const rest = splitter.flush();

  await writeLines(rest);

  if (deadline.isExpired()) {
    return buildFailure(run, 'The build ran for 15 minutes.');
  }

  if (exitCode !== 0) {
    return buildExitFailure(run, exitCode, 'docker compose up failed');
  }

  return runHealthStep(run, app, machine);
}

async function runHealthStep(run: Run, app: ComposeApp, machine: Machine): Promise<StepsOutcome> {
  // only now do the stack's containers run with the config's list
  const secrets = findRepoConfig(run.ctx.config.repos, run.repo)?.secrets ?? [];

  const record = await writeStep(run, 'health', { isBuilt: true, secrets });

  if (record === null) {
    return { kind: 'stopped' };
  }

  const isHealthy = await waitForHealth(run.ctx, {
    url: machine.url,
    health: app.health,
    deadlineMs: run.ctx.clock.now() + healthLimitMs,
    signal: run.signal,
  });

  if (!isHealthy) {
    return buildFailure(
      run,
      `The app did not answer ${app.health} within 2 minutes. It must listen on 0.0.0.0, not only on 127.0.0.1.`,
    );
  }

  return { kind: 'ok' };
}
