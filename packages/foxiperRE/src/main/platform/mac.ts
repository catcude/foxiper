/** The only Mac-specific code in the app. None of it can run on the computer this was written on; INSTALL.md lists the checks. */
import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import type { Platform } from './index.ts';

export const KEYCHAIN_SERVICE = 'Foxiper Real Estate';
export const KEYCHAIN_ACCOUNT = 'foxiper-link';
const SECURITY = '/usr/bin/security';

const run = (cmd: string, args: string[]) => new Promise<{ code: number; out: string }>(resolve => {
  execFile(cmd, args, { timeout: 10_000 }, (e, out) => resolve({ code: e ? Number((e as { code?: unknown }).code) || 1 : 0, out: String(out) }));
});

/** `security -i` reads its command from standard input, so the token never shows up in the process list. */
const viaStdin = (line: string) => new Promise<void>((resolve, reject) => {
  const p = spawn(SECURITY, ['-i'], { stdio: ['pipe', 'ignore', 'ignore'] });
  p.on('error', reject);
  p.on('close', code => (code === 0 ? resolve() : reject(new Error('Keychain refused to save the Foxiper link token.'))));
  p.stdin.end(`${line}\n`);
});

export const mac: Platform = {
  async serviceToken() {
    const read = () => run(SECURITY, ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-a', KEYCHAIN_ACCOUNT, '-w']);
    const found = (await read()).out.trim();
    if (/^[0-9a-f]{64}$/.test(found)) return found;
    const token = randomBytes(32).toString('hex');
    await viaStdin(`add-generic-password -U -s "${KEYCHAIN_SERVICE}" -a "${KEYCHAIN_ACCOUNT}" -w ${token}`);
    if ((await read()).out.trim() !== token) throw new Error('Keychain didn’t keep the Foxiper link token.');
    return token;
  },
  async diskProtection() {
    const { out } = await run('/usr/bin/fdesetup', ['status']);
    return /FileVault is On/i.test(out) ? 'on' : /FileVault is Off/i.test(out) ? 'off' : null;
  },
};
