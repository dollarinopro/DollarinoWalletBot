import { defineConfig } from 'vitest/config';
import { sharedTestOptions } from '../../vitest.config.base.mts';

export default defineConfig({
  test: {
    ...sharedTestOptions,
    maxWorkers: 2,
  },
});
