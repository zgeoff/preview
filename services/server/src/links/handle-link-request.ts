import type { Preview } from '@stickybeak/contract';
import type { PreviewResult, Previews } from '@stickybeak/previews';
import { match } from 'ts-pattern';
import { buildPageResponse } from './build-page-response.ts';
import { isOwnPageRequest } from './is-own-page-request.ts';

// The link of a preview. A GET redirects to a ready app, after it deploys or wakes it. A POST is
// the retry button.
export function handleLinkRequest(
  previews: Previews,
  request: Request,
  id: string,
): Promise<Response> {
  return match(request.method)
    .with('GET', () => handleOpenLink(previews, request, id))
    .with('POST', () => handleRetry(previews, request, id))
    .otherwise(() => Promise.resolve(new Response('Method not allowed', { status: 405 })));
}

async function handleOpenLink(previews: Previews, request: Request, id: string): Promise<Response> {
  if (!isOwnPageRequest(request.headers)) {
    return new Response('Open this link as a page.', { status: 403 });
  }

  const current = await previews.read(id);

  // a failed deploy stays on its page until someone asks for another try
  const isSettled = current.kind !== 'ok' || isFinal(current.preview);
  const result = isSettled ? current : await previews.open(id);

  return readLinkResponse(previews, id, result);
}

function isFinal(preview: Preview): boolean {
  return preview.status === 'ended' || preview.status === 'failed';
}

const reloadSeconds = 3;

async function readLinkResponse(
  previews: Previews,
  id: string,
  result: PreviewResult,
): Promise<Response> {
  if (result.kind === 'preview-not-found') {
    return buildPageResponse(404, { title: 'No such preview', paragraphs: [] });
  }

  if (result.kind === 'preview-ended') {
    return buildEndedResponse();
  }

  if (result.kind !== 'ok') {
    return buildFailureResponse(id, 'The machine host has no room to wake the preview.', '');
  }

  const preview = result.preview;

  if (preview.status === 'ended') {
    return buildEndedResponse();
  }

  if (preview.status === 'ready' && preview.url !== null) {
    return new Response(null, {
      status: 302,
      headers: { location: preview.url, 'cache-control': 'no-store' },
    });
  }

  const output = await readLogTail(previews, id);

  if (preview.failure !== null) {
    const reason = `Step ${preview.failure.step}: ${preview.failure.message}`;

    return buildFailureResponse(id, reason, output);
  }

  return buildPageResponse(202, {
    title: 'Starting the preview',
    paragraphs: [`${preview.repo} is ${preview.status}. This page reloads itself.`],
    output,
    reloadSeconds,
  });
}

function buildEndedResponse(): Response {
  return buildPageResponse(410, { title: 'This preview has ended', paragraphs: [] });
}

function buildFailureResponse(id: string, reason: string, output: string): Response {
  return buildPageResponse(502, {
    title: 'The preview did not start',
    paragraphs: [reason],
    output,
    retryPath: `/open/${encodeURIComponent(id)}`,
  });
}

const shownLogLines = 50;

async function readLogTail(previews: Previews, id: string): Promise<string> {
  const logs = await previews.readLogs({
    previewID: id,
    source: { kind: 'build' },
    tail: shownLogLines,
  });

  if (logs.kind !== 'ok') {
    return '';
  }

  const lines = await Array.fromAsync(logs.lines);

  return lines.map((line) => line.text).join('\n');
}

async function handleRetry(previews: Previews, request: Request, id: string): Promise<Response> {
  if (
    request.headers.get('sec-fetch-site') !== 'same-origin' ||
    !isOwnPageRequest(request.headers)
  ) {
    return new Response('Press the button on the preview page.', { status: 403 });
  }

  const result = await previews.open(id);

  return match(result.kind)
    .with('preview-not-found', 'preview-ended', () => readLinkResponse(previews, id, result))
    .otherwise(() =>
      Promise.resolve(
        new Response(null, {
          status: 303,
          headers: { location: `/open/${encodeURIComponent(id)}` },
        }),
      ),
    );
}
