import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['shared/**/*.test.ts', 'bitbuddies-frontend/src/**/*.test.ts'],
    environment: 'node',
  },
});
