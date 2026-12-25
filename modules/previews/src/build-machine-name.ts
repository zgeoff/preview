// The repo's name, cleaned up and cut short, and the end of the preview's ID: 3 to 31 lower-case
// letters, digits and single hyphens, with a letter first.
export function buildMachineName(repo: string, previewID: string): string {
  const name = repo
    .slice(repo.indexOf('/') + 1)
    .toLowerCase()
    .replaceAll(/[^\da-z]+/gu, '-')
    .replace(/^[^a-z]+/u, '')
    .slice(0, 24)
    .replace(/-+$/u, '');

  const suffix = previewID.slice(previewID.indexOf('_') + 1);

  return `${name === '' ? 'preview' : name}-${suffix}`;
}
