/** For development and tests on other systems. She never runs this. */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Platform } from './index.ts';

export const other = (dataDir: string): Platform => ({
  async serviceToken() {
    const f = join(dataDir, 'dev-token');
    if (!existsSync(f)) writeFileSync(f, randomBytes(32).toString('hex'), { mode: 0o600 });
    return readFileSync(f, 'utf8');
  },
  diskProtection: async () => null,
});
