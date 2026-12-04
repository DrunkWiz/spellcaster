import { defineConfig } from 'vitest/config';

// Browser checks (npm run test:browser): drive the built dist/ in an isolated,
// temporary Playwright Chromium profile with a fake camera. They never touch
// the user's own browser, tabs or webcam, and cannot validate real-hand
// recognition. See tests/browser/harness.ts.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/browser/**/*.e2e.ts'],
    // Bounded so a stalled Chromium fails fast instead of hanging the run.
    testTimeout: 60_000,
    hookTimeout: 120_000,
    teardownTimeout: 30_000,
    // Wall-clock cap for any expect.poll that doesn't set its own.
    expect: { poll: { timeout: 5_000, interval: 100 } },
    // One Chromium at a time keeps CPU-only CI machines stable.
    fileParallelism: false,
  },
});
