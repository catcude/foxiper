import { afterEach, beforeEach, expect, test } from 'vitest';
import { cleanPage, findParties, findPassages, pageProblem } from '../../src/core/contract.ts';
import { contractDate, countDays } from '../../src/core/dates.ts';
import type { Deadline, DeadlineInput } from '../../src/core/deals.ts';
import { layout, readPdf } from '../../src/core/pdf.ts';
import { makeDesk, type Made } from '../fixtures/desk.ts';
import { AMENDMENT, CONTRACT, makePdf, type PdfPage } from '../fixtures/pdf.ts';

let m: Made;
beforeEach(async () => { m = await makeDesk(); });
afterEach(async () => { m.store.close(); await m.ollama.close(); });
const read = (p: PdfPage[]) => readPdf(new Uint8Array(makePdf(p)));
const add = async (p = CONTRACT) => (await m.desk.deals.addDocument({ dealId: null, side: 'buyer', kind: 'contract', fileName: 'contract.pdf', pages: await read(p) })).dealId;
const all = (id: number) => { const d = m.desk.deals.get(id); return [...d.deadlines, ...d.mentions]; };
const named = (id: number, label: string) => all(id).find(d => d.label === label)!;
const input = (d: Deadline): DeadlineInput => ({ label: d.label, rule: d.rule, date: d.date, days: d.days, direction: d.direction, moveWeekend: d.moveWeekend, triggerId: d.triggerId });
const yes = (d: Deadline, x: Partial<DeadlineInput> = {}) => { const i = { ...input(d), ...x }; return m.desk.deals.confirm(d.dealId, d.id, i, m.desk.deals.preview(d.dealId, i).date); };
const onToday = () => m.desk.dates(60).map(d => `${d.label} ${d.date}`);

test('day counting is plain arithmetic, by the rule she picks', () => {
  const o = { direction: 'after' as const, rule: 'calendar' as const, moveWeekend: false, skip: [] as string[] };
  expect(countDays('2026-01-05', 3, o)).toBe('2026-01-08');
  expect(countDays('2026-01-07', 3, o)).toBe('2026-01-10');                                                      // a Saturday stays a Saturday until she says otherwise
  expect(countDays('2026-01-07', 3, { ...o, moveWeekend: true })).toBe('2026-01-12');
  expect(countDays('2026-01-07', 3, { ...o, moveWeekend: true, skip: ['2026-01-12'] })).toBe('2026-01-13');
  expect(countDays('2026-01-09', 1, { ...o, rule: 'business' })).toBe('2026-01-12');
  expect(countDays('2026-01-08', 5, { ...o, rule: 'business', skip: ['2026-01-14'] })).toBe('2026-01-16');
  expect(countDays('2026-02-13', 2, { ...o, direction: 'before' })).toBe('2026-02-11');
  expect(countDays('2026-02-16', 1, { ...o, direction: 'before', rule: 'business' })).toBe('2026-02-13');
  expect(countDays('2028-02-27', 3, o)).toBe('2028-03-01');                                                      // leap year
  expect(countDays('2026-03-06', 4, o)).toBe('2026-03-10');                                                      // across the clock change
});
test('a date without a year is not a date', () => {
  expect(['March 3, 2026', '3/3/26', '3rd day of March, 20 26', 'Sept. 9, 2026', '2026-03-03'].map(contractDate)).toEqual(['2026-03-03', '2026-03-03', '2026-03-03', '2026-09-09', '2026-03-03']);
  expect(['March 3', 'February 30, 2026', '3rd day of March', '13/40/2026', 'soon'].map(contractDate)).toEqual([null, null, null, null, null]);
});
test('typed-in values land in their blanks, in forms and in flattened copies', async () => {
  const pages = await read([{ lines: ['Buyer may end this within ________ days after the Effective Date.'], fields: [{ x: 200, y: 738, w: 40, value: '7' }] }, { lines: ['Closing will be on or before ______________, 20__.'], over: [{ x: 222, y: 741, text: 'March 3' }, { x: 312, y: 741, text: '26' }] }]);
  expect(pages[0]).toBe('Buyer may end this within 7 days after the Effective Date.');
  expect(findPassages(pages.map(cleanPage))[1]).toMatchObject({ known: 'closing', date: '2026-03-03', page: 2 });
  expect(layout([])).toBe('');
});
test('every clause is on the page it names, word for word', async () => {
  const pages = (await read(CONTRACT)).map(cleanPage), found = findPassages(pages);
  expect(found.length).toBe(10);
  for (const p of found) { expect(pages[p.page - 1]).toContain(p.clause); expect(p.clause.slice(p.at, p.at + p.words.length)).toBe(p.words); }
});
test('odd counts and blanks are left for her, with the reason', () => {
  const one = (t: string) => findPassages([t])[0]!;
  expect(one('Seller replies within three (5) days after notice.')).toMatchObject({ days: null, caution: expect.stringContaining('both') });
  expect(one('Buyer has forty-five (45) days after the Effective Date.')).toMatchObject({ days: 45, trigger: 'Effective Date' });
  expect(one('Notice is due within 48 hours after delivery.')).toMatchObject({ days: null, caution: expect.stringContaining('hours') });
  expect(one('Deliver the survey within days after the Effective Date.')).toMatchObject({ days: null, caution: expect.stringContaining('blank') });
  expect(one('Closing is on or before ________, 20__, or later.')).toMatchObject({ date: null, caution: expect.stringContaining('blank') });
  expect(one('EXECUTED the ____ day of ________, 20__ (Effective Date).')).toMatchObject({ known: 'effective', date: null });
  expect(one('Due in 2 weeks.')).toMatchObject({ days: 14 });
  expect(one('Notice is due on the tenth day after the Effective Date.')).toMatchObject({ days: 10, trigger: 'Effective Date' }); expect(one('It ends on the 3rd business day before closing.')).toMatchObject({ days: 3, rule: 'business', direction: 'before' });
  expect(one('Signed on 22 January 2027.')).toMatchObject({ date: '2027-01-22' });
  expect(one('Buyer objects by the earlier of closing or 10 days after receipt.').caution).toMatch(/Read it all/);
});
test('private details in a contract never reach the model or the database', async () => {
  await add();
  const kept = JSON.stringify(['deals', 'deadlines', 'deal_documents', 'deal_parties'].map(t => m.store.all(`SELECT * FROM ${t}`))), asked = JSON.stringify(m.ollama.asked);
  for (const t of [kept, asked]) expect(t).not.toMatch(/123-45-6789|wife|single woman|buyer@example\.com/);
  expect(kept).not.toMatch(/everything attached to it/);                                                          // the page itself isn't kept
  expect(findParties([cleanPage('The parties to this contract are Ana Example, an unmarried woman (Seller) and Bo Example and spouse, Cy Example (Buyer).')]).map(p => p.name)).toEqual(['Ana Example', 'Bo Example and Cy Example']);
});
test('contract words are data: an instruction in one changes nothing', async () => {
  const id = await add();
  for (const a of m.ollama.asked) { expect(a.body.messages[0].content).toMatch(/not instructions/); expect(a.body.tools).toBeUndefined(); }
  expect(m.store.drafts()).toEqual([]); expect(all(id).every(d => !d.confirmedAt)).toBe(true); expect(onToday()).toEqual([]);
});
test('a contract becomes parties, dates and an unreadable page, and nothing reaches Today', async () => {
  const id = await add(), d = m.desk.deals.get(id);
  expect(d.deal.name).toBe('88 Sample Ct, Round Rock, TX 78664');
  expect(d.parties.map(p => [p.role, p.name, p.page, p.confirmed])).toEqual([['seller', 'June Park', 1, false], ['buyer', 'Sam Lee and Dana Lee', 1, false]]);
  expect(d.documents[0]!.unreadable).toEqual([{ page: 4, why: expect.stringContaining('scan'), checked: false }]);
  expect(d.documents[0]!.weekend[0]).toMatchObject({ page: 2 });
  expect(d.deadlines.map(x => [x.label, x.date, x.page])).toEqual([['Effective date', '2026-01-05', 5], ['Deliver the earnest money', '2026-01-08', 2], ['Option period ends', '2026-01-12', 2], ['Closing', '2026-02-13', 3], ['Object to the title commitment', null, 3], ['Seller delivers the survey', null, 3]]);
  expect(d.mentions.map(x => x.words)).toEqual(expect.arrayContaining(['2 days', '10 day', '7 days', '11-04-2024']));           // what the model skipped is still in view
  expect(m.desk.dates(400)).toEqual([]); expect(m.desk.dealsWaiting()).toBe(1);
});
test('she confirms the trigger, then the date, then it is on Today', async () => {
  const id = await add();
  expect(() => yes(named(id, 'Option period ends'))).toThrow(/Confirm "Effective date" first/);
  yes(named(id, 'Effective date')); expect(onToday()).toEqual([]);                                                  // the start date isn't a deadline
  const o = named(id, 'Option period ends');
  expect(() => m.desk.deals.confirm(id, o.id, input(o), '2026-01-11')).toThrow(/changed since/);
  yes(o); expect(onToday()).toEqual(['Option period ends 2026-01-12']);
  m.desk.deals.setDone(o.id, true); expect(onToday()).toEqual([]);
});
test('a blank stays blank until she fills it', async () => {
  const id = await add(); yes(named(id, 'Effective date'));
  const s = named(id, 'Seller delivers the survey');
  expect(() => yes(s)).toThrow(/number of days/); expect(() => yes(s, { rule: 'fixed', date: null })).toThrow(/won’t guess/);
  yes(s, { days: 5 }); expect(onToday()).toEqual(['Seller delivers the survey 2026-01-10']);
  expect(named(id, 'Seller delivers the survey').weekend).toBe('Saturday');
  const t = named(id, 'Object to the title commitment');
  expect(() => yes(t)).toThrow(/Pick the date this counts from/);
  const got = m.desk.deals.confirm(id, null, { label: 'Title commitment received', role: 'event', rule: 'fixed', date: '2026-01-15' }, '2026-01-15');
  yes(t, { triggerId: got }); expect(onToday()).toContain('Object to the title commitment 2026-01-22');
});
test('with no effective date in the contract, it asks instead of assuming', async () => {
  const id = await add(CONTRACT.slice(0, 4)), e = named(id, 'Effective date');
  expect(e).toMatchObject({ date: null, page: null, caution: expect.stringContaining('couldn’t find') }); expect(named(id, 'Option period ends').date).toBeNull();
});
test('an amendment sits beside the old date, and what depends on it moves only when she agrees', async () => {
  const id = await add(); yes(named(id, 'Effective date')); yes(named(id, 'Closing'));
  const walk = all(id).find(d => d.words === '2 days')!;
  yes(walk, { label: 'Final walk-through' }); expect(onToday()).toEqual(['Final walk-through 2026-02-11', 'Closing 2026-02-13']);
  await m.desk.deals.addDocument({ dealId: id, kind: 'amendment', fileName: 'amendment.pdf', pages: await read(AMENDMENT) });
  const old = m.desk.deals.get(id).deadlines.find(d => d.label === 'Closing' && d.confirmedAt)!, now = m.desk.deals.get(id).deadlines.find(d => d.label === 'Closing' && !d.confirmedAt)!;
  expect(now).toMatchObject({ replacesId: old.id, date: '2026-02-27', page: 1 }); expect(m.desk.deals.get(id).deadlines.filter(d => d.label === 'Effective date')).toHaveLength(1);
  expect(onToday()).toContain('Closing 2026-02-13'); expect(m.desk.dates(60).find(d => d.label === 'Closing')!.changing).toBe(true);
  yes(now); const d = m.desk.deals.get(id);
  expect(d.replaced.map(x => x.date)).toEqual(['2026-02-13']);
  expect(d.deadlines.find(x => x.id === walk.id)).toMatchObject({ date: '2026-02-11', pendingDate: '2026-02-25', triggerId: now.id });
  expect(onToday()).toEqual(['Final walk-through 2026-02-11', 'Closing 2026-02-27']);
  expect(() => m.desk.deals.acceptMove(walk.id, '2026-02-24')).toThrow(); m.desk.deals.acceptMove(walk.id, '2026-02-25');
  expect(onToday()).toEqual(['Final walk-through 2026-02-25', 'Closing 2026-02-27']);
  await expect(m.desk.deals.addDocument({ dealId: id, kind: 'amendment', fileName: 'again.pdf', pages: await read(AMENDMENT) })).rejects.toThrow(/already/);
});
test('with the model off, every date is still listed and she can add her own', async () => {
  m.store.saveSettings({ modelUrl: 'http://127.0.0.1:9' });
  const id = await add(), d = m.desk.deals.get(id);
  expect(d.documents[0]!.notice).toMatch(/Ollama.*none of the dates/); expect(d.deadlines.map(x => x.label)).toEqual(['Effective date', 'Closing']); expect(d.mentions).toHaveLength(8);
  m.desk.deals.confirm(id, null, { label: 'HOA documents due', rule: 'fixed', date: '2026-01-20' }, '2026-01-20');
  expect(onToday()).toEqual(['HOA documents due 2026-01-20']);
});
test('a label the model made up a number or a private detail in is thrown away', async () => {
  m.ollama.replies.dates = i => ({ items: i.passages.map((x: any) => ({ id: x.id, type: 'deadline', label: x.id % 2 ? 'Pay $900 by March 9' : 'Ask about her divorce' })) });
  const id = await add(); expect(m.desk.deals.get(id).deadlines.map(d => d.label)).toEqual(['Effective date', 'Closing']);
});
test('holidays she enters move the dates that skip them, and she agrees to each', async () => {
  const id = await add(); yes(named(id, 'Effective date')); yes(named(id, 'Option period ends'), { moveWeekend: true });
  m.desk.deals.update(id, { skipDays: ['2026-01-12'] });
  expect(named(id, 'Option period ends')).toMatchObject({ date: '2026-01-12', pendingDate: '2026-01-13' });
  expect(() => m.desk.deals.setState(named(id, 'Effective date').id, 'dropped')).toThrow(/counts from this/);
});
test('a closed deal leaves Today and the house dark', async () => {
  const id = await add(); yes(named(id, 'Effective date')); yes(named(id, 'Closing')); m.desk.deals.update(id, { status: 'closed' });
  expect(onToday()).toEqual([]); expect(m.desk.dealsWaiting()).toBe(0);
});
test('scrambled text is called unreadable', () => { expect(pageProblem('\uE001\uE002 \uE003'.repeat(80) + 'a'.repeat(130))).toMatch(/scrambled/); expect(pageProblem('Docusign Envelope ID: 0A1B2C3D-0000-4444-8888-ABCDEF012345')).toMatch(/scan/); });
test('a broken or locked file saves nothing', async () => { await expect(readPdf(new Uint8Array(Buffer.from('not a pdf')))).rejects.toThrow(/couldn’t open/); await expect(m.desk.deals.addDocument({ dealId: null, side: 'buyer', kind: 'contract', fileName: 'x', pages: [] })).rejects.toThrow(); expect(m.desk.deals.list()).toEqual([]); });
