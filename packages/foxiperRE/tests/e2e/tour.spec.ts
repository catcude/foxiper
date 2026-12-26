import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test, type Page } from '@playwright/test';
import { launch } from './launch.ts';

const TITLES = ['Your house', 'Today', 'People', 'Drafts', 'Listings', 'Deals', 'Buyers & Sellers', 'Once a week'];
const open = async (p: Page) => { await p.getByRole('navigation').getByRole('button', { name: /^Settings/ }).click(); await p.getByRole('button', { name: 'Show me around' }).click(); await expect(p.getByRole('heading', { level: 1, name: 'A look around' })).toBeFocused(); };
const step = (p: Page, n: number) => expect(p.getByRole('heading', { level: 2, name: TITLES[n]!, exact: true })).toBeVisible();
function records(dir: string) {
  const db = new DatabaseSync(join(dir, 'desk.db'), { readOnly: true });
  const names = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).all() as { name: string }[], all = names.map(t => [t.name, db.prepare(`SELECT * FROM ${t.name}`).all()]);
  db.close(); return JSON.stringify(all);
}

test('the tour opens from Settings, goes by keyboard, touches no records and comes back', async () => {
  const r = await launch({ sample: true, offline: true }), p = r.page, before = records(r.dir), said: string[] = [];
  await expect(p.getByText('A look around')).toHaveCount(0);                                                        // never by itself
  await open(p);
  for (let i = 0; i < TITLES.length; i++) { await step(p, i); said.push(await p.locator('.tour-words').innerText()); if (i < TITLES.length - 1) await p.keyboard.press('ArrowRight'); }
  await expect(p.getByRole('button', { name: 'Next' })).toHaveCount(0); await p.keyboard.press('ArrowLeft'); await step(p, 6);
  const words = said.join(' '); for (const must of [/Read every draft before it goes out/, /Nothing sends itself/, /check each date against it/, /I can miss one/]) expect(words).toMatch(must);
  await p.getByRole('button', { name: 'Start over' }).focus(); await p.keyboard.press('Enter'); await step(p, 0);
  await p.getByRole('button', { name: 'Next' }).focus(); await p.keyboard.press('Enter'); await step(p, 1);
  await p.keyboard.press('Escape'); await expect(p.getByRole('heading', { level: 1, name: 'Settings' })).toBeFocused();
  await open(p); await p.getByRole('button', { name: 'Leave the tour' }).click(); await expect(p.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await open(p); await p.keyboard.press('Control+4'); await expect(p.getByRole('heading', { level: 1, name: 'Deals' })).toBeVisible();
  expect(records(r.dir)).toBe(before); expect(r.ollama.asked).toEqual([]);
  await r.close();
});
test('it moves on by itself, and Pause holds it with a finished picture on the next step', async () => {
  const r = await launch(), p = r.page; await open(p); await step(p, 0);
  await expect(p.getByRole('heading', { level: 2, name: 'Today' })).toBeVisible({ timeout: 10_000 });
  await p.getByRole('button', { name: 'Pause' }).click(); await p.getByRole('button', { name: 'Next' }).click(); await step(p, 2);
  await p.waitForTimeout(8500); await step(p, 2); await expect(p.getByText('Logged: dropped by, Ben Whitlock.')).toHaveCSS('opacity', '1');
  await p.getByRole('button', { name: 'Play' }).click(); await expect(p.getByRole('heading', { level: 2, name: 'Drafts' })).toBeVisible({ timeout: 10_000 });
  await r.close();
});
test('with Reduce Motion the steps are still and wait for her', async () => {
  const r = await launch(), p = r.page; await p.emulateMedia({ reducedMotion: 'reduce' }); await open(p);
  await expect(p.getByRole('button', { name: 'Pause' })).toHaveCount(0); expect(await p.evaluate(() => document.querySelector('.tour-stage')!.getAnimations({ subtree: true }).length)).toBe(0);
  await p.waitForTimeout(8500); await step(p, 0); await p.keyboard.press('ArrowRight'); await step(p, 1); await expect(p.getByText('Send roof info, Friday')).toHaveCSS('opacity', '1');
  await r.close();
});
