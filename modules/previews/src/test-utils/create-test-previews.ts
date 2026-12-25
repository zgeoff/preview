import { createFakeClock } from '@zgeoff/testing/clock';
import type { FakeClock } from '@zgeoff/testing/clock';
import { createPreviews } from '../create-previews.ts';
import type { Previews } from '../create-previews.ts';
import type { PreviewsConfig } from '../types.ts';
import { createFakeCodeHost } from './create-fake-code-host.ts';
import type { FakeCodeHost } from './create-fake-code-host.ts';
import { createFakeMachineHost } from './create-fake-machine-host.ts';
import type { FakeMachineHost } from './create-fake-machine-host.ts';
import { createFakePreviewStore } from './create-fake-preview-store.ts';
import type { FakePreviewStore } from './create-fake-preview-store.ts';

export const testStartMs = Date.parse('2026-01-05T09:00:00.000Z');

export interface TestPreviews {
  readonly previews: Previews;
  readonly machines: FakeMachineHost;
  readonly codeHost: FakeCodeHost;
  readonly store: FakePreviewStore;
  readonly clock: FakeClock;
  readonly log: string[];

  // Sets what the app answers its health check with. Null is silence, and 'hang' never answers.
  readonly setAppStatus: (status: number | 'hang' | null) => void;
  readonly probed: string[];

  // Starts a second service on the same store and hosts, as a restart does.
  readonly createRestarted: (config?: Partial<PreviewsConfig>) => Previews;
}

export function createTestPreviews(config: Partial<PreviewsConfig> = {}): TestPreviews {
  const machines = createFakeMachineHost();
  const codeHost = createFakeCodeHost();
  const store = createFakePreviewStore();
  const clock = createFakeClock({ startMs: testStartMs });
  const log: string[] = [];
  const probed: string[] = [];
  let appStatus: number | 'hang' | null = 200;
  let count = 0;

  const createService = (overrides: Partial<PreviewsConfig> = {}) =>
    createPreviews({
      machines,
      codeHost,
      store,
      clock,
      createID: () => {
        count += 1;

        return `p${String(count).padStart(5, '0')}`;
      },
      probeApp: async (url) => {
        probed.push(url);

        if (appStatus === 'hang') {
          await new Promise<never>(() => {});
        }

        return typeof appStatus === 'number' ? { status: appStatus } : null;
      },
      log: (message) => {
        log.push(message);
      },
      config: {
        publicURL: 'https://preview.test',
        repos: [{ name: 'acme/greenhouse', secrets: ['mail'] }, { name: 'orchard/*' }],
        expiry: { defaultMs: 24 * 3_600_000, cap: '7d' },
        idleAfterMs: 30 * 60_000,
        ...overrides,
      },
    });

  return {
    previews: createService(config),
    machines,
    codeHost,
    store,
    clock,
    log,
    probed,
    setAppStatus: (status) => {
      appStatus = status;
    },
    createRestarted: (overrides) => createService({ ...config, ...overrides }),
  };
}
