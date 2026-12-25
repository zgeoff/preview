import { createTestNetwork } from '@zgeoff/testing/fetch';

// The one msw network of the test process, which the test preload sets up. A test adds the
// handlers of a fake GitHub of its own, on its own clock.
export const network = createTestNetwork({ handlers: [] });
