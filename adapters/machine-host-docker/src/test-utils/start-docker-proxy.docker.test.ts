import { expect, onTestFinished, test } from 'bun:test';
import { startDockerProxy } from './start-docker-proxy.ts';

test('it passes a docker command on to the daemon, also after a cut', async () => {
  const proxy = await startDockerProxy();

  onTestFinished(proxy.stop);

  proxy.cut();

  const child = Bun.spawn(['docker', 'version', '--format', '{{.Server.Os}}'], {
    env: { ...process.env, DOCKER_HOST: proxy.host },
  });

  const output = await new Response(child.stdout).text();

  expect(output).toBe('linux\n');
});
