import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['tests/{core,http}/**/*.test.ts'] } });
