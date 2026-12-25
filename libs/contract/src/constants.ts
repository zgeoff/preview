import * as z from 'zod';

// A whole number and a unit, such as '90m', '24h' or '3d'.
const durationSchema = z
  .string()
  .regex(/^[1-9]\d{0,5}[mhd]$/u, 'Give a whole number and m, h or d, such as 24h.');

export const previewStatusSchema = z.enum([
  'waiting',
  'queued',
  'building',
  'ready',
  'asleep',
  'failed',
  'ended',
]);

export const deployStepSchema = z.enum([
  'read-compose',
  'start-machine',
  'send-source',
  'build',
  'health',
  'wake',
]);

const pullRequestSourceSchema = z.object({
  kind: z.literal('pull-request'),
  number: z.number().int(),
});

const refSourceSchema = z.object({ kind: z.literal('ref'), ref: z.string() });
const sourceSchema = z.discriminatedUnion('kind', [pullRequestSourceSchema, refSourceSchema]);

export const previewSchema = z.object({
  previewID: z.string(),
  repo: z.string(),
  source: sourceSchema,
  status: previewStatusSchema,
  commit: z.string().describe('What the next deploy runs.'),
  deployedCommit: z.string().nullable().describe('What the newest successful deploy ran.'),
  linkURL: z.string(),
  url: z.string().nullable().describe("The app's own origin. Null until a machine exists."),
  failure: z
    .object({ step: deployStepSchema, message: z.string() })
    .nullable()
    .describe("Null unless status is 'failed'."),
  createdAt: z.string(),
  expiresAt: z.string().nullable().describe("Null for a pull request's preview."),
});

export const logLineSchema = z.object({ at: z.string(), text: z.string() });

export const runResultSchema = z.object({
  exitCode: z.number().int(),
  stdout: z.string(),
  stderr: z.string(),
  isTruncated: z.boolean(),
});

const repoSchema = z
  .string()
  .regex(/^[\w.-]+\/[\w.-]+$/u, 'Name the repo as owner/name.')
  .describe('The repo, such as acme/greenhouse.');

const previewIDSchema = z.string().min(1).describe('The preview, such as pv_k3f9x2.');

const refSchema = z
  .string()
  .min(1)
  .describe('A branch or a tag, resolved once. A branch wins over a tag of the same name.');

const commitSchema = z
  .string()
  .regex(/^[\da-f]{40}$/u, 'Give the full 40-character SHA.')
  .describe("A full SHA in the ref's history, to deploy in place of the ref's newest.");

export const createInputSchema = z.object({
  repo: repoSchema,
  ref: refSchema,
  commit: commitSchema.optional(),
  expiresIn: durationSchema.optional().describe('How long the preview lives, such as 3d.'),
});

export const previewIDInputSchema = z.object({ previewID: previewIDSchema });

export const listInputSchema = z
  .object({
    repo: repoSchema.optional(),
    pullRequest: z.number().int().positive().optional(),
    includeEnded: z.boolean().optional(),
  })
  .default({});

export const redeployInputSchema = z
  .object({
    previewID: previewIDSchema,
    ref: refSchema.optional(),
    commit: commitSchema.optional(),
  })
  .refine((input) => input.commit === undefined || input.ref !== undefined, {
    error: 'A commit needs a ref beside it.',
    path: ['commit'],
  });

export const extendInputSchema = z.object({
  previewID: previewIDSchema,
  expiresIn: durationSchema.describe('The preview then expires this long from now, such as 3d.'),
});

const buildLogSchema = z.object({ kind: z.literal('build') });
const serviceNameSchema = z.string().min(1);
const serviceLogSchema = z.object({ kind: z.literal('service'), service: serviceNameSchema });
const logSourceSchema = z.discriminatedUnion('kind', [buildLogSchema, serviceLogSchema]);

export const logsInputSchema = z.object({
  previewID: previewIDSchema,
  source: logSourceSchema,
  tail: z.number().int().min(1).max(5000).optional().describe('Lines to start from. Default 200.'),
  follow: z.boolean().optional(),
});

export const runInputSchema = z.object({
  previewID: previewIDSchema,
  service: z.string().min(1).describe('A service of the Compose file.'),
  argv: z.array(z.string()).min(1).describe('The command and its arguments.'),
});

// Each typed error, keyed by its kind, with the message and the HTTP status it is sent with.
export const errorItems = {
  'preview-not-found': { message: 'No preview has that ID.' },
  'preview-ended': { message: 'The preview has ended.' },
  'repo-not-allowed': {
    message: "The server's config does not allow that repo.",
    data: z.object({ repo: z.string() }),
  },
  'ref-not-found': {
    message: 'The repo has no branch or tag of that name.',
    data: z.object({ ref: z.string() }),
  },
  'commit-not-in-ref': {
    message: "The commit is not in the ref's history.",
    data: z.object({ commit: z.string(), ref: z.string() }),
  },
  'compose-file-missing': {
    message: 'The commit has no preview/compose.yaml.',
    data: z.object({ commit: z.string() }),
  },
  'expiry-over-cap': {
    message: 'The expiry is longer than the cap.',
    data: z.object({ cap: durationSchema }),
  },
  'follows-pull-request': {
    message: 'The preview follows its pull request, so it takes no ref and no expiry.',
  },
  busy: {
    message: 'A deploy is queued or running. Wait for it, then try again.',
    data: z.object({ status: z.enum(['queued', 'building']) }),
  },
  'not-running': {
    message: 'No deploy of this preview got past its build, or the wake for this call failed.',
  },
  'service-not-found': {
    message: 'The Compose file has no service of that name.',
    data: z.object({ services: z.array(z.string()) }),
  },
  'machine-no-room': { message: 'The machine host has no room to wake the preview.' },
  'github-unavailable': { message: 'GitHub did not answer. Try again.' },
  'run-interrupted': {
    message:
      "The command reached its 10 minute limit, or its connection dropped. It may still run in the service's container until the next deploy.",
  },
};

export const errorStatuses: Readonly<Record<keyof typeof errorItems, number>> = {
  'preview-not-found': 404,
  'preview-ended': 410,
  'repo-not-allowed': 403,
  'ref-not-found': 404,
  'commit-not-in-ref': 422,
  'compose-file-missing': 422,
  'expiry-over-cap': 422,
  'follows-pull-request': 409,
  busy: 409,
  'not-running': 409,
  'service-not-found': 404,
  'machine-no-room': 503,
  'github-unavailable': 503,
  'run-interrupted': 504,
};
