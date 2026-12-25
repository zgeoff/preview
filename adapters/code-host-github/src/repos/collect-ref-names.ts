const fullSHA = /^[\da-f]{40}$/iu;
const namespaces = ['refs/heads/', 'refs/tags/'];

const forbiddenSegments = new Set(['', '.', '..']);

// The full refs that a caller's ref can mean, the one that wins first. A bare SHA names none,
// because GitHub serves a fork's commits through the parent repo.
export function collectRefNames(ref: string): string[] {
  if (fullSHA.test(ref) || ref.split('/').some((segment) => forbiddenSegments.has(segment))) {
    return [];
  }

  if (ref.startsWith('refs/')) {
    return namespaces.some((namespace) => ref.startsWith(namespace)) ? [ref] : [];
  }

  return namespaces.map((namespace) => `${namespace}${ref}`);
}
