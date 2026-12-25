import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type ElectronApplication, type Page } from '@playwright/test';
import { fakeOllama, type FakeOllama } from '../fixtures/ollama.ts';

export interface Running { app: ElectronApplication; page: Page; dir: string; ollama: FakeOllama; env: Record<string, string>; close(): Promise<void> }
export const ARGS = process.getuid?.() === 0 ? ['--no-sandbox', '.'] : ['.'];

export async function launch(opts: { dir?: string; sample?: boolean; offline?: boolean; wait?: boolean } = {}): Promise<Running> {
  const dir = opts.dir ?? mkdtempSync(join(tmpdir(), 'fre-e2e-')), ollama = await fakeOllama();
  const env = { ...process.env, FRE_DATA_DIR: dir, FRE_OLLAMA_URL: opts.offline ? 'http://127.0.0.1:9' : ollama.url } as Record<string, string>;
  const app = await _electron.launch({ args: ARGS, env });
  const page = await app.firstWindow();
  await page.getByRole('heading', { level: 1 }).waitFor();
  if (opts.sample) { await page.getByRole('button', { name: 'Load sample data' }).click(); await page.getByRole('heading', { name: 'Waiting to hear from you' }).waitFor(); }
  return { app, page, dir, ollama, env, close: async () => { await app.close(); await ollama.close(); } };
}
