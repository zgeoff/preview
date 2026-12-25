import { expect, test } from 'bun:test';
import { buildMachineName } from './build-machine-name.ts';

test.each([
  ['a plain name', 'acme/greenhouse', 'greenhouse-k3f9x2'],
  ['capitals, dots and underscores', 'acme/My__App.web', 'my-app-web-k3f9x2'],
  ['a name that starts with digits', 'acme/2048-game', 'game-k3f9x2'],
  ['a name with no letter', 'acme/123', 'preview-k3f9x2'],
  ['a long name', 'acme/a-very-long-repository-name-indeed', 'a-very-long-repository-n-k3f9x2'],
  [
    'a cut that ends on a hyphen',
    'acme/abcdefghijklmnopqrstuvw-xyz',
    'abcdefghijklmnopqrstuvw-k3f9x2',
  ],
])('it names the machine of %s', (_label, repo, name) => {
  expect(buildMachineName(repo, 'pv_k3f9x2')).toBe(name);
});
