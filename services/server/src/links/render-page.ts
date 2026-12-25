export interface Page {
  readonly title: string;
  readonly paragraphs: readonly string[];

  // Shown as text in a preformatted block.
  readonly output?: string;

  // A button that sends a POST to this path.
  readonly retryPath?: string;

  // Reloads the page after this many seconds, with no script.
  readonly reloadSeconds?: number;
}

// One of the link's pages. Every value that comes from a preview is escaped, so build output and
// failures show as text.
export function renderPage(page: Page): string {
  const reload =
    page.reloadSeconds === undefined
      ? ''
      : `<meta http-equiv="refresh" content="${page.reloadSeconds}">`;

  const paragraphs = page.paragraphs.map((text) => `<p>${renderText(text)}</p>`).join('');
  const output = page.output === undefined ? '' : `<pre>${renderText(page.output)}</pre>`;

  const retry =
    page.retryPath === undefined
      ? ''
      : `<form method="post" action="${renderText(page.retryPath)}"><button>Try again</button></form>`;

  return `<!doctype html><html lang="en"><head><meta charset="utf-8">${reload}<meta name="viewport" content="width=device-width, initial-scale=1"><title>${renderText(page.title)}</title><style>body{font-family:system-ui,sans-serif;margin:2rem auto;max-width:48rem;padding:0 1rem}pre{background:#f4f4f4;overflow:auto;padding:1rem}</style></head><body><h1>${renderText(page.title)}</h1>${paragraphs}${retry}${output}</body></html>`;
}

const escapes: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function renderText(text: string): string {
  return text.replaceAll(/[&<>"']/gu, (character) => escapes[character] ?? character);
}
