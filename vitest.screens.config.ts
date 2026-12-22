import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config.ts';

/** Browser tests of the built screens. Run `npm run build` first. */
export default mergeConfig({ ...base, test: { ...base.test, include: [] } }, defineConfig({ test: { include: ['apps/web/e2e/**/*.test.ts'], testTimeout: 60_000, hookTimeout: 60_000 } }));
