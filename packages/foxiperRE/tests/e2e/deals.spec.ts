import { expect, test, type Page } from '@playwright/test';
import { addDays, isoDay } from '../../src/core/dates.ts';
import { AMENDMENT, CONTRACT, makePdf, type PdfPage } from '../fixtures/pdf.ts';
import { launch } from './launch.ts';

const room = (p: Page, name: string) => p.getByRole('navigation').getByRole('button', { name: new RegExp(`^${name}`) });
const now = isoDay(new Date()), words = (day: string) => new Date(`${day}T12:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }), longDay = (day: string) => new Date(`${day}T12:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
/** The same made-up papers, dated around today so they land on Today. */
const signed = new Date(`${now}T12:00`), day = signed.getDate(), month = signed.toLocaleDateString('en-US', { month: 'long' });
const dated = (pages: PdfPage[], closing: string) => makePdf(pages.map(p => ({ ...p, lines: p.lines?.map(l => l.replace('5th day of January, 2026', `${day}th day of ${month}, ${signed.getFullYear()}`).replace(/February (?:13|27), 2026/, words(closing))) })));
const file = (name: string, buffer: Buffer) => ({ name, mimeType: 'application/pdf', buffer });
const closing = addDays(now, 12), moved = addDays(now, 20);

async function addContract(p: Page) {
  await room(p, 'Deals').click(); await p.getByRole('button', { name: 'Add a deal' }).click();
  await p.getByLabel('You represent the').selectOption('buyer');
  await p.getByLabel('Signed contract, as a PDF').setInputFiles(file('sample.pdf', dated(CONTRACT, closing)));
  await p.getByRole('button', { name: 'Read the contract' }).click();
  await expect(p.getByRole('heading', { name: '88 Sample Ct, Round Rock, TX 78664' })).toBeVisible();
}
const yes = (p: Page) => p.getByRole('button', { name: 'Yes, that’s right' }).click();

test('a contract goes from PDF to Today, one confirmed date at a time, and an amendment moves it', async () => {
  const r = await launch(), p = r.page;
  await addContract(p);
  await expect(p.getByText('I couldn’t read page 4 of sample.pdf.')).toBeVisible();
  await expect(room(p, 'Deals')).toHaveAccessibleName(/1 waiting for you/);
  await p.getByRole('button', { name: 'These names are right' }).click();
  await expect(p.getByText('(Effective Date).')).toBeVisible(); await expect(p.getByText('Page 5 of sample.pdf')).toBeVisible(); await yes(p);
  await expect(p.locator('.timeline')).toContainText('Effective date');
  await room(p, 'Today').click(); await expect(p.getByText('Dates coming up')).toHaveCount(0);                      // nothing she hasn't agreed to
  await room(p, 'Deals').click(); await p.getByRole('button', { name: /^Option period ends/ }).click();
  const card = p.getByRole('group', { name: 'Option period ends' });
  await expect(card.locator('blockquote')).toContainText('within 7 days after the Effective Date'); await expect(card.getByText(longDay(addDays(now, 7)))).toBeVisible();
  await yes(p); await p.getByRole('button', { name: /^Closing/ }).click(); await expect(p.getByRole('group', { name: 'Closing' })).toBeVisible(); await yes(p); await expect(p.locator('.timeline')).toContainText('Closing');
  await p.getByText(/^Other dates I found/).click(); await p.getByRole('button', { name: /This is a deadline \(2 days/ }).click();
  await p.getByLabel('What it is').fill('Final walk-through'); await expect(p.locator('.lands')).toContainText(longDay(addDays(closing, -2))); await yes(p);
  await room(p, 'Today').click();
  await expect(p.locator('.dates')).toContainText('Option period ends'); await expect(p.locator('.dates')).toContainText('Final walk-through');

  await room(p, 'Deals').click();
  await p.getByLabel('Add a PDF').setInputFiles(file('change.pdf', dated(AMENDMENT, moved))); await p.getByRole('button', { name: 'Read it' }).click();
  await p.getByRole('button', { name: /^Closing/ }).click();
  const both = p.getByRole('group', { name: 'Old and new' }); await expect(both).toContainText(longDay(closing)); await expect(both).toContainText(longDay(moved)); await yes(p);
  await expect(p.getByRole('heading', { name: 'Final walk-through would move' })).toBeVisible();
  await p.getByRole('button', { name: 'Yes, move it' }).click(); await expect(p.getByRole('heading', { name: /would move/ })).toHaveCount(0);
  await r.close();
  const again = await launch({ dir: r.dir }); await room(again.page, 'Deals').click();
  await expect(again.page.locator('.timeline')).toContainText('Final walk-through'); await again.close();
});

test('with the model off she can read a contract and add dates herself', async () => {
  const r = await launch({ offline: true }), p = r.page;
  await addContract(p);
  await expect(p.locator('.notice').getByText(/I sorted none of the dates/)).toBeVisible(); await expect(p.getByText(/^Other dates I found \(8\)/)).toBeVisible();
  await p.getByRole('button', { name: 'Add a date by hand' }).click();
  const card = p.getByRole('group', { name: 'A date you add' }); await card.getByLabel('What it is').fill('HOA papers due'); await card.getByLabel('Date', { exact: true }).fill(addDays(now, 3)); await card.getByRole('button', { name: 'Yes, that’s right' }).click();
  await room(p, 'Today').click(); await expect(p.locator('.dates')).toContainText('HOA papers due');
  await p.getByRole('button', { name: 'Done: HOA papers due' }).click(); await expect(p.locator('.dates')).toHaveCount(0);
  await r.close();
});

test('a file that isn’t a PDF is refused in plain words', async () => {
  const r = await launch(), p = r.page; await room(p, 'Deals').click(); await p.getByRole('button', { name: 'Add a deal' }).click();
  await p.getByLabel('You represent the').selectOption('seller'); await p.getByLabel('Signed contract, as a PDF').setInputFiles(file('x.pdf', Buffer.from('hello'))); await p.getByRole('button', { name: 'Read the contract' }).click();
  await expect(p.locator('.toast.bad')).toContainText('couldn’t open that file as a PDF'); await r.close();
});

test('checklists tick, change and stay changed', async () => {
  const r = await launch({ sample: true }), p = r.page; await room(p, 'Deals').click();
  await p.getByRole('checkbox', { name: 'Book the inspection' }).check(); await expect(p.getByText('4 of 21 done')).toBeVisible();
  await p.getByRole('button', { name: /^Edit list/ }).click(); await p.getByLabel('New line for Contract to close').fill('Bring doughnuts'); await p.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(p.getByText('4 of 22 done')).toBeVisible(); await p.getByRole('button', { name: 'Remove: Hand over the keys' }).click(); await expect(p.getByText('4 of 21 done')).toBeVisible();
  await p.getByRole('button', { name: 'Start new lists like this one' }).click(); await expect(p.getByText('You changed it, so have your broker look at it again.')).toBeVisible();
  await r.close();
});

test('buyer and seller paths: notes after a showing, offer math, and an update that waits for her', async () => {
  const r = await launch({ sample: true }), p = r.page; await p.getByRole('button', { name: 'Showing, 9 Birch Ln' }).click();
  await p.getByRole('button', { name: 'Add notes for 9 Birch Ln' }).click(); await p.getByLabel('What they liked').fill('Big windows'); await p.getByLabel('Where they landed').selectOption('yes'); await p.getByRole('button', { name: 'Save notes' }).click();
  await expect(p.getByText('2 showings. 1 would offer, 1 maybe.')).toBeVisible();
  await p.getByLabel('What they need').fill('a safe neighborhood'); await p.getByRole('button', { name: 'Add', exact: true }).click(); await expect(p.locator('.toast.bad')).toContainText('who lives nearby');
  await p.getByRole('button', { name: 'Sellers', exact: true }).click(); await p.getByRole('button', { name: /^June Park/ }).click();
  await expect(p.locator('.offers .total')).toContainText('$395,150'); await expect(p.locator('.offers .total')).toContainText('Before 5 unknowns');
  await p.getByLabel('Agreed repairs, Priya Nair’s buyer').fill('1,150'); await p.keyboard.press('Enter'); await expect(p.locator('.offers .total')).toContainText('$394,000');
  await p.getByRole('button', { name: 'Write June’s update' }).click();
  const card = p.getByRole('article', { name: 'Email' }); await expect(card).toBeVisible(); await expect(card.getByRole('button', { name: 'Copy' })).toBeDisabled();
  await r.close();
});
