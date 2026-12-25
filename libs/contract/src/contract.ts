import { eventIterator, oc } from '@orpc/contract';
import { openapi } from '@orpc/openapi';
import { pick } from '@zgeoff/std';
import * as z from 'zod';
import {
  createInputSchema,
  errorItems,
  extendInputSchema,
  listInputSchema,
  logLineSchema,
  logsInputSchema,
  previewIDInputSchema,
  previewSchema,
  redeployInputSchema,
  runInputSchema,
  runResultSchema,
} from './constants.ts';

// stickybeak's API. The server serves it, and the CLI is generated from it.
export const contract = {
  previews: {
    create: oc
      .meta(
        openapi({
          description:
            'Makes a preview of a branch or a tag of an allowed repo and starts its first deploy.',
        }),
      )
      .input(createInputSchema)
      .output(previewSchema)
      .errors(
        pick(errorItems, [
          'repo-not-allowed',
          'ref-not-found',
          'commit-not-in-ref',
          'compose-file-missing',
          'expiry-over-cap',
          'github-unavailable',
        ]),
      ),
    get: oc
      .meta(openapi({ description: 'Returns one preview.' }))
      .input(previewIDInputSchema)
      .output(previewSchema)
      .errors(pick(errorItems, ['preview-not-found'])),
    list: oc
      .meta(
        openapi({
          description:
            'Lists previews, newest first. Ended previews are left out unless asked for.',
        }),
      )
      .input(listInputSchema)
      .output(z.array(previewSchema)),
    open: oc
      .meta(
        openapi({
          description:
            'Makes a preview run its commit: deploys it, wakes it, or retries the deploy or wake that failed.',
        }),
      )
      .input(previewIDInputSchema)
      .output(previewSchema)
      .errors(pick(errorItems, ['preview-not-found', 'preview-ended', 'machine-no-room'])),
    wait: oc
      .meta(
        openapi({
          description:
            'Returns when a preview is neither queued nor building, or after 60 seconds as it is then.',
        }),
      )
      .input(previewIDInputSchema)
      .output(previewSchema)
      .errors(pick(errorItems, ['preview-not-found'])),
    redeploy: oc
      .meta(
        openapi({
          description:
            'Deploys again with empty volumes. A ref first moves a preview that has no pull request.',
        }),
      )
      .input(redeployInputSchema)
      .output(previewSchema)
      .errors(
        pick(errorItems, [
          'preview-not-found',
          'preview-ended',
          'follows-pull-request',
          'busy',
          'ref-not-found',
          'commit-not-in-ref',
          'compose-file-missing',
          'github-unavailable',
        ]),
      ),
    extend: oc
      .meta(openapi({ description: "Sets a preview's expiry from now, at most the cap." }))
      .input(extendInputSchema)
      .output(previewSchema)
      .errors(
        pick(errorItems, [
          'preview-not-found',
          'preview-ended',
          'expiry-over-cap',
          'follows-pull-request',
        ]),
      ),
    end: oc
      .meta(openapi({ description: 'Ends a preview and deletes its machine.' }))
      .input(previewIDInputSchema)
      .output(previewSchema)
      .errors(pick(errorItems, ['preview-not-found'])),
    logs: oc
      .meta(
        openapi({
          description: "Streams the newest deploy's build output, or one Compose service's log.",
        }),
      )
      .input(logsInputSchema)
      .output(eventIterator(logLineSchema))
      .errors(
        pick(errorItems, [
          'preview-not-found',
          'preview-ended',
          'busy',
          'not-running',
          'service-not-found',
          'machine-no-room',
        ]),
      ),
    run: oc
      .meta(
        openapi({
          description:
            'Runs a command in a running container of one Compose service, for up to 10 minutes.',
        }),
      )
      .input(runInputSchema)
      .output(runResultSchema)
      .errors(
        pick(errorItems, [
          'preview-not-found',
          'preview-ended',
          'busy',
          'not-running',
          'service-not-found',
          'machine-no-room',
          'run-interrupted',
        ]),
      ),
  },
};
