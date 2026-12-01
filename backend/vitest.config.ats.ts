import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/ats/**/*.ats-spec.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // One Chromium per worker file; combos run sequentially inside it.
    fileParallelism: false,
  },
});
