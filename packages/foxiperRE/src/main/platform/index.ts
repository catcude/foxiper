import { mac } from './mac.ts';
import { other } from './other.ts';

export interface Platform {
  /** Where the token Foxiper uses is kept. Created on first run. */
  serviceToken(): Promise<string>;
  /** What to tell her about disk encryption, or null when it can't be checked. Never changes the setting. */
  diskProtection(): Promise<'on' | 'off' | null>;
}
export const platform = (dataDir: string): Platform => (process.platform === 'darwin' ? mac : other(dataDir));
