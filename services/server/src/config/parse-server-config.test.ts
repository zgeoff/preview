import { expect, test } from 'bun:test';
import { buildConfigText } from '../test-utils/build-config-text.ts';
import { parseServerConfig } from './parse-server-config.ts';

test('it gives each optional field its default', () => {
  const parsed = parseServerConfig(buildConfigText('/var/lib/stickybeak.db'));

  expect(parsed).toMatchObject({
    kind: 'ok',
    config: { expiry: { default: '24h', cap: '7d' }, idleAfter: '30m' },
  });
});

test.each([
  [
    'a public URL without https',
    'publicURL: http://127.0.0.1:8417',
    'publicURL: http://previews.test',
    'publicURL: use https',
  ],
  [
    'a public URL with a path',
    'publicURL: http://127.0.0.1:8417',
    'publicURL: https://previews.test/app',
    'an origin alone',
  ],
  ['an unknown field', 'repos:', 'colour: green\nrepos:', 'colour'],
  [
    'a duration with no unit',
    'repos:',
    'idleAfter: "30"\nrepos:',
    'idleAfter: Give a whole number',
  ],
  [
    'a default expiry over the cap',
    'repos:',
    'expiry: { default: 9d }\nrepos:',
    'longer than expiry.cap',
  ],
  [
    'a secret that no machine config defines',
    '- name: acme/greenhouse',
    '- name: acme/greenhouse\n    secrets: [mail]',
    'acme/greenhouse names the secret mail',
  ],
  [
    'a memory limit below the memory',
    'image: preview',
    'image: preview\n  memoryMiB: 4096',
    'machines.maxMemoryMiB: it is less than',
  ],
  [
    'an impz URL that is no web address',
    'url: https://impz.test',
    'url: ssh://impz.test',
    'machines.url',
  ],
  [
    'an impz URL over plain HTTP to another computer',
    'url: https://impz.test',
    'url: http://impz.test',
    'machines.url: use https',
  ],
  ['a token hash that is not SHA-256', 'sha256: ', 'sha256: nope', 'tokens.0.sha256'],
  [
    'a deployment name that a container cannot carry',
    /machines:[\s\S]*$/u,
    'machines: { kind: docker, deployment: "home lab", allowPrivileged: true }',
    'machines.deployment: Give letters',
  ],
  [
    'a secret variable that is no variable name',
    /machines:[\s\S]*$/u,
    'machines: { kind: docker, deployment: home, allowPrivileged: true, secrets: { mail: { variable: "A=B", valueFile: /x } } }',
    'machines.secrets.mail.variable: Give a variable name',
  ],
  [
    'a secret variable that the docker command reads',
    /machines:[\s\S]*$/u,
    'machines: { kind: docker, deployment: home, allowPrivileged: true, secrets: { mail: { variable: DOCKER_HOST, valueFile: /x } } }',
    'machines.secrets.mail.variable: Give a name other than',
  ],
])('it refuses %s', (_label, from, to, message) => {
  const text = buildConfigText('/var/lib/stickybeak.db').replace(from, to);
  const parsed = parseServerConfig(text);

  expect(parsed).toStrictEqual({ kind: 'invalid', message: expect.stringContaining(message) });
});

test.each([
  ['repo', 'acme/greenhouse', 'Acme/Greenhouse'],
  ['owner', 'acme/*', 'ACME/*'],
])('it refuses the same %s twice in different letter case', (_label, first, second) => {
  const text = buildConfigText('/var/lib/stickybeak.db').replace(
    '- name: acme/greenhouse',
    `- name: ${first}\n  - name: ${second}`,
  );

  const parsed = parseServerConfig(text);

  expect(parsed).toStrictEqual({
    kind: 'invalid',
    message: `repos: ${first} and ${second} are the same name to GitHub, which ignores letter case. Keep one entry.`,
  });
});

test("it allows a repo beside its owner's wildcard in another letter case", () => {
  const text = buildConfigText('/var/lib/stickybeak.db').replace(
    '- name: acme/greenhouse',
    '- name: acme/greenhouse\n  - name: Acme/*',
  );

  const parsed = parseServerConfig(text);

  expect(parsed).toMatchObject({
    kind: 'ok',
    config: { repos: [{ name: 'acme/greenhouse' }, { name: 'Acme/*' }] },
  });
});

test.each(['http://127.0.0.1:7080', 'http://localhost:7080', 'http://[::1]:7080'])(
  'it takes an impz URL over plain HTTP on loopback, such as %s',
  (url) => {
    const text = buildConfigText('/var/lib/stickybeak.db').replace(
      'url: https://impz.test',
      `url: ${url}`,
    );

    const parsed = parseServerConfig(text);

    expect(parsed).toMatchObject({ kind: 'ok', config: { machines: { url } } });
  },
);

test('it refuses Docker machines behind a public URL', () => {
  const text = buildConfigText('/var/lib/stickybeak.db')
    .replace(
      /machines:[\s\S]*$/u,
      'machines: { kind: docker, deployment: home, allowPrivileged: true }',
    )
    .replace('publicURL: http://127.0.0.1:8417', 'publicURL: https://previews.test');

  const parsed = parseServerConfig(text);

  expect(parsed).toStrictEqual({ kind: 'invalid', message: expect.stringContaining('loopback') });
});

test.each([
  ['a webhook address with no port', 'webhook: { listen: localhost, secretFile: /s }', 'listen'],
  ['a poll interval of nothing', 'pollEvery: 0m', 'pollEvery'],
])('it refuses %s', (_title, line, field) => {
  const text = buildConfigText('/var/lib/stickybeak.db').replace(
    'appKeyFile: /run/secrets/app-key',
    `appKeyFile: /run/secrets/app-key\n  ${line}`,
  );

  const parsed = parseServerConfig(text);

  expect(parsed).toStrictEqual({ kind: 'invalid', message: expect.stringContaining(field) });
});

test('it refuses a file that is not YAML', () => {
  const parsed = parseServerConfig('repos: [');

  expect(parsed).toStrictEqual({ kind: 'invalid', message: 'The config file is not YAML.' });
});
