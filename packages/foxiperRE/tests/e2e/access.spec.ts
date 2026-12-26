import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { launch, type Running } from './launch.ts';

const ROOMS = ['Today', 'People', 'Groups', 'Listings', 'Deals', 'Deal details', 'New deal', 'Buyers', 'Sellers', 'Settings', 'Tour', 'Tour, Deals', 'Tour, last'];
const INSIDE: Record<string, string> = { Groups: 'People', 'Deal details': 'Deals', 'New deal': 'Deals', Sellers: 'Buyers', Tour: 'Settings', 'Tour, Deals': 'Settings', 'Tour, last': 'Settings' };
const tour = async (p: Page, step?: RegExp) => { await p.getByRole('button', { name: 'Show me around' }).click(); if (step) await p.getByRole('button', { name: step }).click(); };
/** Screens behind a room's front page: every fold open, a date being changed, a checklist being edited. */
const unfold = (p: Page) => p.evaluate(() => document.querySelectorAll('main details').forEach(d => { (d as HTMLDetailsElement).open = true; }));
const OPEN: Record<string, (p: Page) => Promise<unknown>> = {
  Deals: p => p.getByRole('heading', { name: /^To check/ }).waitFor(),
  'Deal details': async p => { await p.getByRole('button', { name: /^Object to the title/ }).click(); await p.getByRole('button', { name: 'Change Option period ends' }).click(); await p.getByRole('button', { name: /^Edit list/ }).click(); await unfold(p); },
  'New deal': p => p.getByRole('button', { name: 'Add a deal' }).click(),
  Buyers: async p => { await p.getByRole('button', { name: 'Buyers', exact: true }).click(); await p.getByRole('button', { name: 'Add notes for 9 Birch Ln' }).click(); },
  Sellers: async p => { await p.getByRole('button', { name: 'Sellers', exact: true }).click(); await p.getByRole('button', { name: /^June Park/ }).click(); await p.getByText('Offers side by side').waitFor(); await unfold(p); },
};
Object.assign(OPEN, { Tour: (p: Page) => tour(p), 'Tour, Deals': (p: Page) => tour(p, /^Step 6/), 'Tour, last': (p: Page) => tour(p, /^Step 8/) });
const size = (r: Running, w: number, h: number) => r.app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]!.setContentSize(w!, h!), [w, h]);

for (const colorScheme of ['light', 'dark'] as const) test(`every room passes the accessibility scan, ${colorScheme}`, async () => {
  test.setTimeout(120_000);                                                // every screen, at three widths
  const r = await launch({ sample: true }), p = r.page, found: string[] = [];
  await p.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
  for (const width of [1280, 1024, 900]) {
    await size(r, width, 840);
    for (const name of ROOMS) {
      await p.getByRole('navigation').getByRole('button', { name: new RegExp(`^${INSIDE[name] ?? name}`) }).click();
      await OPEN[name]?.(p);
      if (name === 'Groups') { await p.getByRole('button', { name: 'Groups', exact: true }).click(); await p.getByRole('button', { name: /^Renters/ }).click(); await p.getByRole('button', { name: /Record permission for/ }).click(); }
      if (name === 'People') await p.getByRole('button', { name: 'Everyone', exact: true }).click();
      if (name === 'People') await p.getByRole('button', { name: /Theo Okafor/ }).click();
      await p.waitForTimeout(300);
      const { violations } = await new AxeBuilder({ page: p }).setLegacyMode().withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      found.push(...violations.flatMap(v => v.nodes.map(n => `${name} ${width}: ${v.id} ${n.target} ${n.failureSummary?.split('\n')[1]?.trim()}`)));
      const wide = await p.evaluate(() => [...document.querySelectorAll('main, body')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.tagName));
      if (wide.length) found.push(`${name} ${width}: scrolls sideways`);
      if (name === 'New deal') await p.keyboard.press('Escape');
    }
  }
  expect(found).toEqual([]);
  await r.close();
});

test('she can do it all from the keyboard', async () => {
  const r = await launch({ sample: true }), p = r.page;
  await p.keyboard.press('Control+3');
  await expect(p.getByRole('heading', { level: 1, name: 'Listings' })).toBeFocused();
  await p.keyboard.press('Control+2');
  await expect(p.getByRole('heading', { level: 1, name: 'People' })).toBeFocused();
  for (const name of ['Everyone', 'Groups']) { await p.keyboard.press('Tab'); await expect(p.getByRole('button', { name, exact: true })).toBeFocused(); }
  await p.keyboard.press('Tab');
  await expect(p.getByRole('button', { name: 'Add someone' })).toBeFocused();
  expect(await p.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).not.toBe('none');
  await p.keyboard.press('Enter');
  await expect(p.getByRole('dialog', { name: 'Add someone' })).toBeVisible();
  await p.getByLabel('Name', { exact: true }).focus(); await p.keyboard.type('Ana Example'); await p.keyboard.press('Enter');
  await expect(p.getByRole('heading', { name: 'Ana Example' })).toBeVisible();
  await p.getByRole('button', { name: 'Import' }).click(); await p.keyboard.press('Escape');
  await expect(p.getByRole('dialog')).toHaveCount(0);
  await r.close();
});

test('Reduce Motion keeps everything still', async () => {
  const r = await launch({ sample: true }), p = r.page;
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.waitForTimeout(800);                                             // let anything that began before the setting changed finish
  await p.keyboard.press('Control+3'); await p.waitForTimeout(60);
  const moving = await p.evaluate(() => document.getAnimations().filter(a => {
    const k = (a.effect as KeyframeEffect).getKeyframes();
    return a.playState === 'running' && k.some(f => f.transform || f.translate || f.offsetDistance) && Number(a.effect!.getTiming().duration) > 1;
  }).map(a => `${(a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty} ${((a.effect as KeyframeEffect).target as Element).className}`));
  expect(moving).toEqual([]);
  await r.close();
});
