import { defineConfig } from 'vitest/config';

export default defineConfig({
  oxc: { decorator: { legacy: true, emitDecoratorMetadata: true } }, // As tsc does; the API description needs it.
  ssr: { resolve: { conditions: ['qms-source'] } },
  test: {
    include: ['packages/**/test/**/*.test.ts', 'apps/*/test/**/*.test.ts', 'test/**/*.test.ts'],
    globalSetup: ['test/global-setup.ts'],
    testTimeout: 60_000, hookTimeout: 60_000, // To end a test that hangs. It says nothing about speed: GitHub's machines can be much slower than ours.
  },
});
