export interface SymbolicLink {
  // The folder that holds the link, from the top of the repo.
  readonly folder: readonly string[];
  readonly target: string;
}

// The path of the first link that leads out of the repo, or null when each one stays inside. A
// link can leave through another one, so each is followed the way the file system follows it.
export function pickEscapingLink(links: ReadonlyMap<string, SymbolicLink>): string | null {
  for (const [path, link] of links) {
    if (resolveLink(links, link, { hops: 0 }) === null) {
      return path;
    }
  }

  return null;
}

interface HopCount {
  hops: number;
}

// The most links that one resolution follows, as Linux does.
const mostHops = 40;

// The path that the link leads to, or null when it leaves the repo or never ends.
function resolveLink(
  links: ReadonlyMap<string, SymbolicLink>,
  link: SymbolicLink,
  count: HopCount,
): readonly string[] | null {
  count.hops += 1;

  if (link.target.startsWith('/') || count.hops > mostHops) {
    return null;
  }

  let at = [...link.folder];

  for (const segment of link.target.split('/')) {
    if (segment === '..') {
      if (at.length === 0) {
        return null;
      }

      at.pop();
    } else if (segment !== '' && segment !== '.') {
      at.push(segment);

      const next = links.get(at.join('/'));

      if (next !== undefined) {
        const resolved = resolveLink(links, next, count);

        if (resolved === null) {
          return null;
        }

        at = [...resolved];
      }
    }
  }

  return at;
}
