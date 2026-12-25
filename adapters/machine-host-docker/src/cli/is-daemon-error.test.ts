import { expect, test } from 'bun:test';
import { isDaemonError } from './is-daemon-error.ts';

test.each([
  ['Error response from daemon: No such container: kiln\nfailed to start containers: kiln\n', true],
  [
    'error during connect: Post "http://docker/v1.55/containers/kiln/start": EOF\nfailed to start containers: kiln\n',
    false,
  ],
  [
    'failed to connect to the docker API at unix:///var/run/docker.sock; check if the path is correct\n',
    false,
  ],
  ['', false],
])('it reads %j as %p', (text, expected) => {
  expect(isDaemonError(text)).toBe(expected);
});
