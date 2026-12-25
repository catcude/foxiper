import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { ARGS, launch } from './launch.ts';

const room = (p: Page, name: string) => p.getByRole('navigation').getByRole('button', { name: new RegExp(`^${name}`) }).click();
const clip = (r: Awaited<ReturnType<typeof launch>>) => r.app.evaluate(({ clipboard }) => clipboard.readText());

test('opening it twice gives one copy, in front', async () => {
  const r = await launch();
  const second = spawn(createRequire(import.meta.url)('electron') as unknown as string, ARGS, { env: r.env, stdio: 'ignore' });
  expect(await new Promise(done => second.on('exit', done))).toBe(0);
  expect(await r.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  expect(JSON.parse(readFileSync(join(r.dir, 'service.json'), 'utf8')).pid).toBe(await r.app.evaluate(() => process.pid));
  await r.close();
  expect(existsSync(join(r.dir, 'service.json'))).toBe(false);
});

test('a messy note becomes a person, a task and a draft, and is still there after a restart', async () => {
  const r = await launch(), p = r.page;
  await p.getByLabel('What happened?').fill('showed Maple St to the Garcias, they liked the yard, worried about the roof. They have two kids. Send roof info by Friday');
  await p.getByRole('button', { name: 'Sort it out' }).click();
  await expect(p.getByText('I left out family makeup.')).toBeVisible();
  await p.getByLabel('Their name').fill('Elena Garcia');
  await p.getByRole('button', { name: 'Save these' }).click();
  await expect(p.getByRole('heading', { name: 'Elena Garcia' })).toBeVisible();
  await expect(p.getByText('Send roof age and repair history')).toBeVisible();
  await expect(p.getByLabel('Email text', { exact: true })).toHaveValue(/^Hi Elena/);
  // Nobody has recorded permission for marketing email, so it can't be approved.
  await expect(p.getByRole('article').getByRole('button', { name: 'Approve' })).toBeDisabled();
  await p.getByLabel('What this message is').selectOption('service');
  await p.getByRole('article').getByRole('button', { name: 'Approve' }).click();
  await expect(p.getByText('Approved', { exact: true }).or(p.getByText(/thing to fix/))).toBeVisible();
  await r.close();

  const again = await launch({ dir: r.dir });
  await room(again.page, 'People');
  await again.page.getByRole('button', { name: /Elena Garcia/ }).click();
  await expect(again.page.getByText('Send roof age and repair history')).toBeVisible();
  expect(await again.page.locator('body').innerText()).not.toMatch(/two kids/);
  await again.close();
});

test('checked facts become approved copy, and an edit takes the approval away', async () => {
  const r = await launch({ sample: true }), p = r.page;
  await room(p, 'Listings');
  const card = p.getByRole('article', { name: 'MLS description' }), text = p.getByLabel('MLS description text');
  await expect(card.locator('mark.hard')).toHaveText(['pool', /young family/i]);
  await text.fill('Three bedrooms and two baths across 1,840 square feet.');
  await card.getByRole('button', { name: 'Run the wording review' }).click();
  await expect(card.getByText('No concerns found in the text reviewed.')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Copy' })).toBeDisabled();
  await card.getByRole('button', { name: 'Approve' }).click();
  await expect(card.getByText('Approved by Rosa Example')).toBeVisible();
  await card.getByRole('button', { name: 'Copy' }).click();
  await expect(p.getByText('Copied.')).toBeVisible();
  expect(await clip(r)).toMatch(/^Three bedrooms and two baths/);
  await text.press('End'); await text.pressSequentially(' It has a pool.');
  await expect(card.getByRole('button', { name: 'Copy' })).toBeDisabled();
  await expect(card.getByText('Approved by')).toHaveCount(0);
  await expect(card.getByText(/1 thing to fix/)).toBeVisible();
  await r.close();
});

test('an opt-out after approval stops the copy', async () => {
  const r = await launch({ sample: true }), p = r.page;
  await room(p, 'People');
  await p.getByRole('button', { name: /Elena Garcia/ }).click();
  const card = p.getByRole('article', { name: 'Email' });
  await card.getByLabel('What this message is').selectOption('marketing');
  await card.getByRole('button', { name: 'Approve' }).click();
  await expect(card.getByRole('button', { name: 'Copy' })).toBeEnabled();
  await p.getByLabel('Opted out of marketing').check();
  await expect(card.getByRole('button', { name: 'Copy' })).toBeDisabled();
  await r.close();
});

test('restoring a backup brings records back but keeps a later opt-out', async () => {
  const r = await launch({ sample: true }), p = r.page;
  await room(p, 'Settings');
  await p.getByRole('button', { name: 'Back up now' }).click();
  await expect(p.getByText('You made this')).toBeVisible();
  await room(p, 'People');
  await p.getByRole('button', { name: /Elena Garcia/ }).click();
  await p.getByLabel('Opted out of marketing').check();
  await p.getByRole('button', { name: /June Park/ }).click();
  await p.getByRole('button', { name: 'Delete this person' }).click();
  await p.getByRole('button', { name: 'Delete', exact: true }).last().click();
  await expect(p.getByRole('button', { name: /June Park/ })).toHaveCount(0);
  await room(p, 'Settings');
  await p.getByRole('listitem').filter({ hasText: 'You made this' }).getByRole('button', { name: 'Restore…' }).click();
  await p.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(p.getByText('Before a restore')).toBeVisible();
  await room(p, 'People');
  await expect(p.getByRole('button', { name: /June Park/ })).toBeVisible();
  await p.getByRole('button', { name: /Elena Garcia/ }).click();
  await expect(p.getByLabel('Opted out of marketing')).toBeChecked();
  await r.close();
});

test('with the model off, she can still work by hand', async () => {
  const r = await launch({ sample: true, offline: true }), p = r.page;
  await p.getByLabel('What happened?').fill('Call June about the inspection on Monday');
  await p.getByRole('button', { name: 'Sort it out' }).click();
  await expect(p.getByRole('region', { name: 'What I got from your note' }).locator('.notice')).toBeVisible();
  await p.getByLabel('New task').fill('Call June');
  await p.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(p.getByText('Call June', { exact: true })).toBeVisible();
  await room(p, 'Listings');
  await p.getByLabel('MLS description text').fill('Three bedrooms.');
  await p.getByRole('button', { name: 'Run the wording review' }).click();
  await expect(p.locator('.toast.bad')).toBeVisible();                       // no model, no review, so no approval
  await expect(p.getByRole('article').getByRole('button', { name: 'Approve' })).toHaveCount(0);
  await r.close();
});

test('a group email goes to the right people and writes the history', async () => {
  const r = await launch({ sample: true }), p = r.page;
  await room(p, 'People'); await p.getByRole('button', { name: 'Groups', exact: true }).click();
  await p.getByLabel('New group').fill('Young families'); await p.getByRole('button', { name: 'Make it' }).click();
  await expect(p.getByText(/not for what kind of people they are/)).toBeVisible();
  await p.getByRole('button', { name: /^Homeowners/ }).click();
  await expect(p.getByText('2 people can get it.', { exact: false })).toBeVisible();
  await p.getByLabel('What’s it about?').fill('Getting pipes ready for a freeze'); await p.getByRole('button', { name: 'Draft it' }).click();
  const card = p.getByRole('article', { name: 'Group email' });
  await expect(card.getByText(/Reply "stop"/)).toBeVisible();
  await card.getByRole('button', { name: 'Approve' }).click();
  await card.getByRole('button', { name: 'Copy addresses' }).click();
  await expect(p.getByText('Paste them in Bcc, not To.', { exact: false })).toBeVisible();
  expect((await clip(r)).split(', ').sort()).toEqual(['ben@example.com', 'theo@example.com']);
  await card.getByRole('button', { name: 'Yes, log it' }).click();
  await expect(card.getByText(/It’s in their history/)).toBeVisible();
  await p.getByRole('button', { name: 'Everyone', exact: true }).click(); await p.getByRole('button', { name: /Ben Whitlock/ }).click();
  await expect(p.getByText('Sent "Before the next freeze"')).toBeVisible();
  await r.close();
});

test('one press on Today logs a visit, and undo takes it back', async () => {
  const r = await launch({ sample: true }), p = r.page, ben = p.getByRole('button', { name: 'Ben Whitlock', exact: true });
  await expect(ben).toBeVisible();
  await p.getByRole('button', { name: /I reached them.*Ben Whitlock/ }).click();
  await p.getByRole('button', { name: 'Dropped by' }).click();
  await expect(p.getByText('Logged: dropped by, Ben Whitlock.')).toBeVisible(); await expect(ben).toHaveCount(0);
  await p.getByRole('button', { name: 'Undo' }).click();
  await expect(ben).toBeVisible();
  await r.close();
});
