import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts', 'scripts/**/*.test.ts'],
    exclude: ['**/node_modules/**', 'blueprint/**'],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**'],
    },
  },
});
