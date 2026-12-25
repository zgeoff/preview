import { defineRig } from '@zgeoff/rig';

export default defineRig({
  lanes: {
    // a test makes real machines, and the journey builds a Compose app in one
    docker: { limit: '300s' },
  },
  programs: {
    stickybeak: {
      package: 'apps/cli',
      source: 'src/main.ts',
      build: 'bun build src/main.ts --target bun --outfile dist/stickybeak.js',
      artifact: 'dist/stickybeak.js',
    },
    'stickybeak-test-server': {
      package: 'services/server',
      source: 'src/test-utils/run-fake-server.ts',
      build:
        'bun build src/test-utils/run-fake-server.ts --target bun --outfile dist/test-server.js',
      artifact: 'dist/test-server.js',
    },
  },
});
