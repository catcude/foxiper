import { afterEach, beforeEach, expect, test } from 'vitest';
import { exportCsv } from '../../src/core/backup.ts';
import { STARTS, type ListKind } from '../../src/core/lists.ts';
import { offerMath, parseMoney } from '../../src/core/money.ts';
import { identity, makeDesk, mapleStreet, type Made } from '../fixtures/desk.ts';

let m: Made, buyer: number, seller: number, home: number;
beforeEach(async () => {
  m = await makeDesk(); identity(m);
  buyer = m.store.addContact({ name: 'Elena Garcia', role: 'buyer' }).id; seller = m.store.addContact({ name: 'June Park', role: 'seller', email: 'june@example.com' }).id;
  home = mapleStreet(m).id; m.store.updateListing(home, { sellerId: seller });
});
afterEach(async () => { m.store.close(); await m.ollama.close(); });

test('money is read exactly or refused', () => {
  expect(['$425,000', '425000', '425k', '1,234.56', ''].map(t => parseMoney(t))).toEqual([{ cents: 42500000 }, { cents: 42500000 }, { cents: 42500000 }, { cents: 123456 }, null]);
  expect(parseMoney('2.5%', true)).toEqual({ pct: 2.5 });
  for (const bad of ['3%', 'about 5000', '4,25,000', '-5', '1.2.3', '1e9']) expect(() => parseMoney(bad), bad).toThrow();
  expect(() => parseMoney('120%', true)).toThrow();
});
test('a missing cost is unknown, never zero', () => {
  const r = offerMath('seller', '$400,000', { credit: '5,000', listing: '3%', repairs: '0' });
  expect(r.total).toBe('$383,000'); expect(r.rows.find(x => x.key === 'repairs')!.amount).toBe('$0'); expect(r.rows.find(x => x.key === 'title')!.amount).toBeNull();
  expect(r.unknown).toEqual(['Buyer’s agent fee, if the seller pays it', 'Title policy', 'Closing and escrow fees', 'Property tax share', 'Other costs']);
  expect(offerMath('seller', '', { credit: '5000', listing: '3%' })).toMatchObject({ total: null, price: null });      // a percent of nothing is unknown
  expect(offerMath('buyer', '300000', { down: '20%', closing: '$6,000', credit: '4,000' })).toMatchObject({ total: '$62,000' });
  expect(offerMath('buyer', '300000', {}).total).toBeNull();
});
test('needs are about the home, the budget and the drive', () => {
  const s = m.desk.sides; s.addNeed(buyer, 'must', 'Three bedrooms and a fenced yard'); s.addNeed(buyer, 'commute', 'Under 20 minutes to work');
  for (const bad of ['A safe neighborhood', 'Good schools', 'Close to a church', 'a mostly Hispanic neighborhood', 'She has two kids so four rooms']) expect(() => s.addNeed(buyer, 'must', bad), bad).toThrow();
  expect(s.needs(buyer).map(n => n.need)).toEqual(['Three bedrooms and a fenced yard', 'Under 20 minutes to work']);
});
test('a showing goes from planned to notes to history, once', () => {
  const s = m.desk.sides, id = s.saveShowing({ contactId: buyer, address: '9 Birch Ln', date: '2026-01-05', time: '16:00' });
  expect(s.waiting()).toBe(1); expect(m.desk.dates()[0]).toMatchObject({ kind: 'showing', who: 'Elena Garcia', open: { record: buyer } });
  s.saveShowing({ id, status: 'done', liked: 'Kitchen', concerns: 'Road noise', verdict: 'maybe' }); s.saveShowing({ id, status: 'done', liked: 'Kitchen light' });
  expect(s.waiting()).toBe(0); expect(m.store.interactions(buyer).map(i => i.summary)).toEqual(['Toured 9 Birch Ln.']); expect(m.store.getContact(buyer).lastContact).toBe('2026-01-05');
  expect(s.summary(s.showings({ contactId: buyer }))).toMatchObject({ total: 1, verdicts: { yes: 0, maybe: 1, no: 0 }, liked: [{ text: 'Kitchen light' }], concerns: [{ text: 'Road noise' }] });
  expect(() => s.saveShowing({ id, concerns: 'They have three kids' })).toThrow(/family makeup/);
  const later = s.saveShowing({ contactId: buyer, address: '1 Oak', date: '2026-01-09' }); expect(() => s.saveShowing({ id: later, status: 'done' })).toThrow(/hasn’t happened/);
  m.store.deleteContact(buyer); expect(m.store.all('SELECT * FROM showings')).toEqual([]);
});
test('offers sit side by side, and an answer due tomorrow lights the room', () => {
  const s = m.desk.sides, a = s.saveOffer({ propertyId: home, label: 'Ben’s buyer', price: '400,000', answerBy: '2026-01-06', costs: { listing: '3%' }, terms: { financing: 'Cash' } });
  s.saveOffer({ propertyId: home, label: 'Priya’s buyer', price: '410,000' });
  expect(s.waiting()).toBe(1); expect(m.desk.dates()[0]).toMatchObject({ kind: 'offer', open: { record: seller } });
  s.saveOffer({ id: a, costs: { title: '2,000' } }); const [x, y] = s.offers({ propertyId: home });
  expect(x!.costs).toEqual({ listing: '3%', title: '$2,000' }); expect(x!.math.total).toBe('$386,000'); expect(y!.math.unknown).toHaveLength(8);
  expect(() => s.saveOffer({ id: a, price: 'lots' })).toThrow(); s.saveOffer({ id: a, status: 'declined' }); expect(s.waiting()).toBe(0);
});
test('the weekly update uses only recorded feedback and waits at the gate', async () => {
  const s = m.desk.sides;
  await expect(s.draftUpdate(home)).rejects.toThrow(/no showing to report/);
  for (const d of ['2026-01-02', '2026-01-03']) s.saveShowing({ propertyId: home, shownBy: 'Ben Whitlock', date: d, status: 'done', liked: 'The yard', concerns: 'Age of the roof' });
  s.saveShowing({ propertyId: home, date: '2025-11-02', status: 'done', liked: 'Old news' });
  const v = await s.draftUpdate(home);
  expect(v).toMatchObject({ status: 'draft', contactId: seller, propertyId: home, type: 'follow_up_email' }); expect(v.check.blocks).toEqual([]);
  expect(JSON.stringify(m.ollama.asked.at(-1)!.input)).not.toMatch(/Old news|Ben Whitlock/);
  const wrong = m.desk.view(m.store.updateDraft(v.id, { body: 'Hi June, 14 people came and one offered $390,000.' })); expect(wrong.check.blocks.map(b => b.quote)).toEqual(['14', '$390,000']);
  m.store.saveSettings({ modelUrl: 'http://127.0.0.1:9' }); expect((await s.draftUpdate(home, true)).body).toMatch(/2 showings[\s\S]*- The yard/);
});
test('talking points keep to her reasons', async () => {
  const s = m.desk.sides; await expect(s.pricePoints(seller)).rejects.toThrow(/price you chose/);
  s.savePlan(seller, { price: '$425,000', reasons: 'New kitchen. Quiet street with no through traffic.' });
  expect(await s.pricePoints(seller)).toEqual({ dropped: 1 }); expect(s.plan(seller).points).not.toMatch(/500,000|Similar/);
  expect(() => s.savePlan(seller, { reasons: 'It’s a safe neighborhood' })).toThrow();
  s.savePlan(seller, { answers: { 'What has you thinking about selling?': 'New job' } }); s.savePlan(seller, { answers: { Other: 'x' } }); expect(Object.keys(s.plan(seller).answers)).toHaveLength(2);
});
test('checklists: tick, edit, reorder, and keep her version for next time', () => {
  const l = m.desk.lists, d = m.desk.deals.create({ name: '88 Sample Ct', side: 'buyer' }), a = l.create('contract_buyer', { dealId: d });
  expect(l.create('contract_buyer', { dealId: d }).id).toBe(a.id); expect(a.items).toHaveLength(STARTS.contract_buyer.length); expect(a.reviewedAt).toBeNull();
  l.updateItem(a.items[0]!.id, { done: true }); l.moveItem(a.items[1]!.id, -1); l.deleteItem(a.items[2]!.id); l.addItem(a.id, 'Bring doughnuts');
  const now = l.get(a.id).items; expect(now[0]!.text).toBe(a.items[1]!.text); expect(now[1]!.done).toBe(true); expect(now.at(-1)!.text).toBe('Bring doughnuts');
  l.setReviewed('contract_buyer', true); expect(l.get(a.id).reviewedAt).toBe('2026-01-05');
  l.saveAsStart(a.id); expect(l.get(a.id).reviewedAt).toBeNull();                                               // a changed list needs a new look
  const next = l.create('contract_buyer', { dealId: m.desk.deals.create({ name: '1 Oak', side: 'buyer' }) }); expect(next.items.map(i => i.text)).toEqual(now.map(i => i.text)); expect(next.items.some(i => i.done)).toBe(false);
  expect(() => l.addItem(a.id, 'Call about her cancer')).toThrow(); expect(() => l.create('nope' as ListKind, { dealId: d })).toThrow();
});
test('the starting lists state no legal deadline or number', () => { for (const t of Object.values(STARTS).flat()) { expect(t).not.toMatch(/\d|\b(?:law|legal|require[sd]? by|statute|TREC|must|compliant)\b/i); expect(t).not.toMatch(/—/); } });
test('the spreadsheet export covers the new rooms', () => { m.desk.sides.saveOffer({ propertyId: home, label: 'Ben', price: '1' }); m.desk.lists.create('launch', { propertyId: home }); expect(exportCsv(m.store, `${m.dir}/x`)).toEqual(expect.arrayContaining(['deal_dates.csv', 'offers.csv', 'checklists.csv'])); });
