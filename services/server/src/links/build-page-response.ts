import { renderPage } from './render-page.ts';
import type { Page } from './render-page.ts';

const pageHeaders = {
  'content-type': 'text/html; charset=utf-8',
  'content-security-policy':
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
};

export function buildPageResponse(status: number, page: Page): Response {
  return new Response(renderPage(page), { status, headers: pageHeaders });
}
