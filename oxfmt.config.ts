import config from '@zgeoff/oxfmt-config';
import { defineConfig } from 'oxfmt';

export default defineConfig({
  ...config,
  ignorePatterns: [
    ...config.ignorePatterns,

    // the hook stub that repo-sync delivers
    '.claude/hooks/**',
    'docs/decisions/**',
    'docs/design/**',
  ],
});
