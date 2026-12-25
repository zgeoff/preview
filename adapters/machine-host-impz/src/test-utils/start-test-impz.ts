import { startTestImpd } from '@impz/testing';
import type { TestImpd } from '@impz/testing';
import { createGuest } from './create-guest.ts';
import type { Guest } from './create-guest.ts';

export interface TestImpz {
  readonly impd: TestImpd;
  readonly guest: Guest;

  // Manages the project `previews` alone, reads the project `orchard`, and can grant the impz
  // secrets `mail-key` and `paint-key`.
  readonly token: string;
}

export interface TestImpzOptions {
  // With no domain, the host has no HTTPS.
  readonly hasHTTPS?: boolean;
  readonly features?: Readonly<Record<string, boolean>>;
}

// A certificate order goes to a loopback port that nothing serves, so no test reaches a real
// authority or DNS provider.
const httpsSettings = {
  IMP_DOMAIN: 'impz.example.com',
  IMP_DNS_PROVIDER: 'challtestsrv',
  IMP_E2E: '1',
  IMP_DNS_API_URL: 'http://127.0.0.1:1',
  IMP_ACME_DIRECTORY: 'http://127.0.0.1:1/directory',
};

// A real impd on stand-ins, with the image `machine`, 2 secrets that no one has granted yet and a
// secret `seed-key` that the token can't grant. It holds 4096 MiB of RAM.
export async function startTestImpz(options: TestImpzOptions = {}): Promise<TestImpz> {
  const guest = createGuest();

  const impd = await startTestImpd({
    env: {
      IMP_RAM_BUDGET_MIB: '4096',
      ...(options.hasHTTPS !== false && httpsSettings),
    },
    guest: { exec: guest.exec },
    ...(options.features !== undefined && { features: options.features }),
  });

  try {
    await impd.seedImage('machine');

    for (const [name, host] of [
      ['mail-key', 'mail.example.com'],
      ['paint-key', 'paint.example.com'],
      ['seed-key', 'seeds.example.com'],
    ] as const) {
      await impd.client.secrets.add({
        name,
        kind: 'static',
        value: 'kiln-key-123',
        rules: [{ host, header: 'authorization', scheme: 'bearer' }],
      });
    }

    const made = await impd.client.tokens.create({
      name: 'previews',
      grants: [
        { scope: 'manage', on: { projects: ['previews'] } },
        { scope: 'read', on: { projects: ['orchard'] } },
      ],
      grantable: ['mail-key', 'paint-key'],
    });

    return { impd, guest, token: made.secret };
  } catch (error) {
    await impd.stop();

    throw error;
  }
}
