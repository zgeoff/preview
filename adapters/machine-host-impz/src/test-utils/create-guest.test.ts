import { expect, onTestFinished, test } from 'bun:test';
import { createReadyImp, startTestImpd } from '@impz/testing';
import { waitFor } from '@zgeoff/testing';
import { createGuest } from './create-guest.ts';

test('it ends a sleeping command once a stop script names its run', async () => {
  const guest = createGuest();

  const impd = await startTestImpd({ guest: { exec: guest.exec } });

  onTestFinished(impd.stop);

  await impd.seedImage('machine');

  await createReadyImp(impd.client, { name: 'kiln', image: 'machine' });

  const sleeping = impd.client.run('kiln', ['sh', '-c', 'exec', 'sh', 'run-1', 'sleep', '60']);

  await waitFor(() => {
    expect(guest.runs).toHaveLength(1);
  });

  await impd.client.run('kiln', ['sh', '-c', 'cgroup.kill', 'sh', 'run-1']);

  const result = await sleeping;

  expect({ signal: result.signal, stops: guest.countStops() }).toStrictEqual({
    signal: 'SIGKILL',
    stops: 1,
  });
});
