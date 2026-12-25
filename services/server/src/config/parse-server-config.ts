import { findRepoConfig, parseDuration } from '@stickybeak/previews';
import * as z from 'zod';
import type { ServerConfig } from '../types.ts';

const duration = z.string().refine((text) => parseDuration(text) !== null, {
  error: 'Give a whole number and m, h or d, such as 24h.',
});

const tokenSchema = z.strictObject({
  name: z.string().min(1),
  sha256: z.string().regex(/^[\da-f]{64}$/u, 'Give the SHA-256 of the token as lower-case hex.'),
});

const secretNames = z.array(z.string().min(1));

const repoSchema = z.strictObject({
  name: z.string().regex(/^[\w.-]+\/(?:[\w.-]+|\*)$/u, 'Name a repo as owner/name, or owner/*.'),
  secrets: secretNames.optional(),
});

const expirySchema = z.strictObject({
  default: duration.default('24h'),
  cap: duration.default('7d'),
});

const listenAddress = z
  .string()
  .regex(
    /^(?:\[[\da-f:]+\]|[^:[\]]+):\d{1,5}$/u,
    'Give a host and a port, such as 127.0.0.1:8417.',
  );

const webhookSchema = z.strictObject({ listen: listenAddress, secretFile: z.string().min(1) });

const githubSchema = z.strictObject({
  appClientID: z.string().min(1),
  appKeyFile: z.string().min(1),
  webhook: webhookSchema.optional(),
  pollEvery: duration.optional(),
});

const impzSecret = z.strictObject({ impzSecret: z.string().min(1) });

const impzSchema = z.strictObject({
  kind: z.literal('impz'),
  url: z.url({ protocol: /^https?$/u }),
  tokenFile: z.string().min(1),
  project: z.string().min(1),
  image: z.string().min(1),
  memoryMiB: z.number().int().positive().default(1024),
  maxMemoryMiB: z.number().int().positive().default(2048),
  secrets: z.record(z.string(), impzSecret).default({}),
});

// The `docker` command that sets the variable reads these itself, and the service sets the others.
const reservedVariable = /^(?:DOCKER_.*|LD_.*|PREVIEW_.*|STICKYBEAK_RUN|PATH|HOME)$/u;

const secretVariable = z
  .string()
  .regex(/^[A-Z_a-z]\w*$/u, 'Give a variable name of letters, digits and underscores.')
  .refine((name) => !reservedVariable.test(name), {
    error: 'Give a name other than PATH, HOME or one that starts with DOCKER_, LD_ or PREVIEW_.',
  });

const dockerSecret = z.strictObject({ variable: secretVariable, valueFile: z.string().min(1) });

// It is part of the name of each container and volume.
const deploymentName = z
  .string()
  .regex(/^[\dA-Za-z][\w.-]*$/u, 'Give letters, digits, dots, hyphens and underscores.');

const dockerSchema = z.strictObject({
  kind: z.literal('docker'),
  deployment: deploymentName,
  allowPrivileged: z.literal(true, {
    error: 'Set it to true to accept that a preview can take over this computer.',
  }),
  maxAwake: z.number().int().positive().default(2),
  secrets: z.record(z.string(), dockerSecret).default({}),
});

const machinesSchema = z.discriminatedUnion('kind', [impzSchema, dockerSchema]);
const publicURL = z.url({ protocol: /^https?$/u });

const configSchema = z.strictObject({
  apiListen: listenAddress.default('127.0.0.1:8417'),
  publicURL,
  databasePath: z.string().min(1),
  tokens: z.array(tokenSchema),
  repos: z.array(repoSchema),
  expiry: expirySchema.prefault({}),
  idleAfter: duration.default('30m'),
  github: githubSchema,
  machines: machinesSchema,
});

export type ParsedServerConfig =
  | { kind: 'ok'; config: ServerConfig }
  | { kind: 'invalid'; message: string };

// Reads the YAML config once. A refusal names each field to fix.
export function parseServerConfig(text: string): ParsedServerConfig {
  const root = parseYAML(text);

  if (root === undefined) {
    return { kind: 'invalid', message: 'The config file is not YAML.' };
  }

  const parsed = configSchema.safeParse(root);

  if (!parsed.success) {
    const problems = parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || 'the file'}: ${issue.message}`,
    );

    return { kind: 'invalid', message: problems.join('\n') };
  }

  const problems = collectConfigProblems(parsed.data);

  if (problems.length > 0) {
    return { kind: 'invalid', message: problems.join('\n') };
  }

  return {
    kind: 'ok',
    config: { ...parsed.data, publicURL: new URL(parsed.data.publicURL).origin },
  };
}

function parseYAML(text: string): unknown {
  try {
    return Bun.YAML.parse(text);
  } catch {
    return undefined;
  }
}

// The rules that take more than one field.
function collectConfigProblems(config: ServerConfig): string[] {
  return [
    ...collectURLProblems(config),
    ...collectRepoProblems(config),
    ...collectSecretProblems(config),
    ...collectExpiryProblems(config),
    ...collectMemoryProblems(config),
  ];
}

const loopbackHost = /^(?:localhost|.+\.localhost|127(?:\.\d{1,3}){3}|\[::1\])$/u;

function collectURLProblems(config: ServerConfig): string[] {
  const url = new URL(config.publicURL);

  const isPublicLoopback = loopbackHost.test(url.hostname);
  const listenHost = config.apiListen.slice(0, config.apiListen.lastIndexOf(':'));
  const isDocker = config.machines.kind === 'docker';
  const problems: string[] = [];

  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    problems.push('publicURL: give an origin alone, with no path.');
  }

  if (url.protocol !== 'https:' && !isPublicLoopback) {
    problems.push('publicURL: use https, unless the host is loopback.');
  }

  // the token of the impz host goes with each call
  if (config.machines.kind === 'impz') {
    const host = new URL(config.machines.url);

    if (host.protocol !== 'https:' && !loopbackHost.test(host.hostname)) {
      problems.push('machines.url: use https, unless the host is loopback.');
    }
  }

  if (isDocker && !(loopbackHost.test(listenHost) && isPublicLoopback)) {
    problems.push(
      'apiListen and publicURL: both must be loopback with Docker machines, because a preview opens only on this computer.',
    );
  }

  return problems;
}

// GitHub ignores case, so two spellings of one name would poll one repo twice.
function collectRepoProblems(config: ServerConfig): string[] {
  const groups = Map.groupBy(config.repos, (repo) => repo.name.toLowerCase());

  return [...groups.values()]
    .filter((repos) => repos.length > 1)
    .map((repos) => {
      const names = repos.map((repo) => repo.name).join(' and ');

      return `repos: ${names} are the same name to GitHub, which ignores letter case. Keep one entry.`;
    });
}

function collectSecretProblems(config: ServerConfig): string[] {
  const defined = config.machines.secrets;

  return config.repos.flatMap((repo) =>
    (findRepoConfig(config.repos, repo.name)?.secrets ?? [])
      .filter((secret) => !Object.hasOwn(defined, secret))
      .map(
        (secret) =>
          `repos: ${repo.name} names the secret ${secret}, which machines.secrets does not define.`,
      ),
  );
}

function collectExpiryProblems(config: ServerConfig): string[] {
  const defaultMs = parseDuration(config.expiry.default) ?? 0;
  const capMs = parseDuration(config.expiry.cap) ?? 0;

  return defaultMs > capMs ? ['expiry.default: it is longer than expiry.cap.'] : [];
}

function collectMemoryProblems(config: ServerConfig): string[] {
  const machines = config.machines;

  return machines.kind === 'impz' && machines.maxMemoryMiB < machines.memoryMiB
    ? ['machines.maxMemoryMiB: it is less than machines.memoryMiB.']
    : [];
}
