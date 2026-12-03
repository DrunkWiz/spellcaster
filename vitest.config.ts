import { defineConfig } from 'vitest/config';

// Tests run in plain Node: no DOM, no camera, no chrome.* and no network.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
