import { afterEach, beforeEach, expect, test } from 'vitest';
import { previewImport, toCsv } from '../../src/core/csv.ts';
import { leadQueue } from '../../src/core/today.ts';
import type { DraftType, Purpose } from '../../src/core/types.ts';
import { identity, makeDesk, type Made } from '../fixtures/desk.ts';

let m: Made;
beforeEach(async () => { m = await makeDesk(); identity(m); });
afterEach(async () => { m.store.close(); await m.ollama.close(); });
const NOTE = 'showed Maple St to the Garcias, they liked the yard, worried about the roof. Told them I would send the roof info by Friday';
const message = (contactId: number, type: DraftType, purpose: Purpose) => m.desk.view(m.store.addDraft({ type, purpose, contactId, propertyId: null, subject: 'Hello', body: 'Hi, I have an answer for you.' }));

test('a note becomes proposals, and nothing is saved until she says so', async () => {
  const c = m.store.addContact({ name: 'Elena Garcia', role: 'buyer' });
  const p = await m.desk.propose(NOTE);
  expect(p).toMatchObject({ contactId: c.id, side: 'buyer', usedModel: true, tasks: [{ due: '2026-01-09', duePhrase: 'by Friday', kind: 'promise' }] });
  expect(m.store.tasks()).toEqual([]); expect(m.store.interactions(c.id)).toEqual([]);
  m.desk.accept(p, { contactId: c.id });
  expect(m.store.tasks()).toHaveLength(1);
  expect(m.store.interactions(c.id)[0]!.stated).toContain('Liked the yard');
  expect(m.store.getContact(c.id)).toMatchObject({ lastContact: '2026-01-05', nextStep: 'Send roof age and repair history', nextStepDue: '2026-01-09' });
});
test('a duplicate name triggers a question instead of a guess', async () => {
  m.store.addContact({ name: 'Elena Garcia' }); m.store.addContact({ name: 'Marco Garcia' });
  const p = await m.desk.propose(NOTE);
  expect(p.contactId).toBeNull(); expect(p.matches.map(x => x.name)).toEqual(['Elena Garcia', 'Marco Garcia']);
});
test('two people with the identical name are both offered', () => {
  m.store.addContact({ name: 'Sam Lee', phone: '512-555-0101' }); m.store.addContact({ name: 'Sam Lee', phone: '512-555-0102' });
  expect(m.desk.matches('Sam Lee').map(x => x.hint)).toEqual([expect.stringContaining('0101'), expect.stringContaining('0102')]);
});
test('dates and names the model made up are dropped', async () => {
  m.ollama.replies.note = () => ({ person_name: 'Beverly Hills', side: null, kind: 'call', summary: 'Call.', stated: [], tasks: [{ title: 'Call back', when: 'next Tuesday', kind: 'promise' }], follow_up: null });
  const p = await m.desk.propose('call them back');
  expect(p.personName).toBeNull(); expect(p.tasks[0]!.due).toBeNull();
});
test('private details never reach the model, the proposal or the database', async () => {
  const p = await m.desk.propose('Showed Maple St to the Garcias. They have three kids. Liked the yard.');
  expect(JSON.stringify(m.ollama.asked)).not.toMatch(/kids/); expect(JSON.stringify(p)).not.toMatch(/kids/); expect(p.removed).toEqual(['family makeup']);
  const c = m.store.addContact({ name: 'Elena Garcia' });
  expect(() => m.store.addInteraction({ contactId: c.id, side: null, kind: 'call', rawNote: 'she is 71.', summary: '', stated: [] })).toThrow(/age/);
  expect(() => m.store.addTask({ title: 'Ask about her surgery' })).toThrow(/health/);
});
test('with the model off, the note box still works by hand', async () => {
  const c = m.store.addContact({ name: 'Elena Garcia' });
  m.store.saveSettings({ modelUrl: 'http://127.0.0.1:9' });
  const p = await m.desk.propose(NOTE);
  expect(p.usedModel).toBe(false); expect(p.contactId).toBe(c.id); expect(p.notice).toMatch(/Ollama/);
  m.desk.accept({ ...p, tasks: [{ title: 'Send roof info', due: null, duePhrase: null, kind: 'todo' }] }, { contactId: c.id });
  expect(m.store.tasks()).toHaveLength(1);
});
test('someone who buys and sells keeps two separate sides', async () => {
  const c = m.store.addContact({ name: 'Elena Garcia', role: 'seller', sellerStage: 'Preparing to list' });
  const p = await m.desk.propose(NOTE);
  m.desk.accept({ ...p, side: 'buyer' }, { contactId: c.id });
  m.store.addInteraction({ contactId: c.id, side: 'seller', kind: 'call', rawNote: 'Seller asked about signs', summary: '', stated: [] });
  expect(m.store.getContact(c.id)).toMatchObject({ role: 'both', sellerStage: 'Preparing to list', buyerStage: '' });
  await m.desk.draftFollowUp(c.id, 'Answer the roof question', { side: 'buyer' });
  expect(JSON.stringify(m.ollama.asked.at(-1)!.input.conversations)).not.toMatch(/signs/);
});

test('permission rules', () => {
  const c = m.store.addContact({ name: 'Elena Garcia', email: 'elena@example.com' });
  const blocks = (t: DraftType, p: Purpose) => message(c.id, t, p).check.blocks.map(b => b.code);
  expect(blocks('follow_up_text', 'service')).toEqual(['permission_unknown']);
  expect(blocks('follow_up_email', 'marketing')).toEqual(['permission_unknown']);
  expect(blocks('follow_up_email', 'service')).toEqual([]);
  expect(() => m.store.setPermission(c.id, 'text', 'yes', null, null)).toThrow(/how they agreed/);
  m.store.setPermission(c.id, 'text', 'yes', '2026-01-02', 'Signed form at the open house');
  expect(blocks('follow_up_text', 'marketing')).toEqual([]);
  m.store.setContactLimits(c.id, { optedOut: true });
  expect(blocks('follow_up_text', 'marketing')).toEqual(['opted_out']);
  expect(m.store.permissionLog(c.id)).toHaveLength(2);
});
test('opting out after approval still stops the copy', () => {
  const c = m.store.addContact({ name: 'Elena Garcia' });
  m.store.setPermission(c.id, 'email', 'yes', '2026-01-02', 'Asked on the phone');
  const v = message(c.id, 'follow_up_email', 'marketing');
  m.desk.approve(v.id, v.body);
  m.store.setContactLimits(c.id, { optedOut: true });
  expect(() => m.desk.release(v.id)).toThrow(/opted out/);
  expect(m.store.getDraft(v.id).status).toBe('draft');
});
test('changing the purpose of an approved message removes its approval', () => {
  const c = m.store.addContact({ name: 'Elena Garcia' });
  const v = message(c.id, 'follow_up_email', 'service');
  m.desk.approve(v.id, v.body);
  expect(m.desk.view(m.store.updateDraft(v.id, { purpose: 'marketing' })).status).toBe('draft');
});
test('a number that isn’t in her notes stops approval until she says it’s right', () => {
  const c = m.store.addContact({ name: 'Elena Garcia' });
  const d = m.store.addDraft({ type: 'follow_up_email', purpose: 'service', contactId: c.id, propertyId: null, subject: 'x', body: 'Homes like this sell for $450,000.' });
  expect(m.desk.view(d).check.blocks.map(w => w.quote)).toEqual(['$450,000']);
  expect(() => m.desk.approve(d.id, d.body)).toThrow();
  expect(m.desk.view(m.store.updateDraft(d.id, { confirmed: ['$450,000'] })).check.blocks).toEqual([]);
  // What qwen3:8b really wrote when asked to answer a roof question it had no answer to.
  const roof = m.store.addDraft({ type: 'follow_up_email', purpose: 'service', contactId: c.id, propertyId: null, subject: 'Roof', body: 'Elena, the roof was replaced in 2020.' });
  expect(m.desk.view(roof).check.blocks.map(b => b.quote)).toEqual(['2020']);
});

test('the queue goes promises, then deadlines, then silence, with a reason each', () => {
  const add = (name: string, lastContact: string | null) => m.store.addContact({ name, role: 'buyer', lastContact }).id;
  const quiet = add('Quiet Quinn', '2025-11-01'), dead = add('Dee Deadline', '2026-01-04'), late = add('Late Larry', '2026-01-04'), soon = add('Soon Sue', '2026-01-04'), no = add('Nope Nora', '2025-01-01');
  add('Fresh Fran', '2026-01-04');
  m.store.setContactLimits(no, { doNotContact: true });
  m.store.addTask({ title: 'offer answer', due: '2026-01-06', kind: 'deadline', contactId: dead });
  m.store.addTask({ title: 'send survey', due: '2026-01-08', kind: 'promise', contactId: soon });
  m.store.addTask({ title: 'send roof info', due: '2026-01-02', kind: 'promise', contactId: late });
  const q = leadQueue(m.store.contacts(), m.store.tasks(), '2026-01-05');
  expect(q.map(x => x.contactId)).toEqual([late, soon, dead, quiet]);
  expect(q.map(x => x.reason)).toEqual(['You promised: send roof info, 3 days overdue', 'You promised: send survey, due in 3 days', 'Their deadline: offer answer, due tomorrow', 'Last contact 65 days ago']);
});

test('CSV import previews, spots duplicates and refuses protected columns', () => {
  m.store.addContact({ name: 'Elena Garcia', email: 'elena@example.com' });
  const r = previewImport('First Name,Last Name,E-mail,Mobile,Type,Birthday,Favorite Color\n"Elena","Garcia",ELENA@example.com,,Buyer,1/1/1970,red\n"O""Neil","Pat, Jr",,512-555-0199,Buyer/Seller,,\n,,x@example.com,,,,', m.store.contacts());
  expect(r.rows[0]).toMatchObject({ name: 'Elena Garcia', duplicateOf: 'Elena Garcia', role: 'buyer' });
  expect(r.rows[1]).toMatchObject({ name: 'O"Neil Pat, Jr', duplicateOf: null, role: 'both' });
  expect(r.rows[2]!.problem).toBe('No name');
  expect(r.refused).toEqual(['Birthday']); expect(r.ignored).toEqual(['Favorite Color']);
  expect(JSON.stringify(r.rows)).not.toContain('1970');
});
test('CSV export defuses formulas and leaves phone numbers alone', () =>
  expect(toCsv([{ a: '=HYPERLINK("x")', b: '+1 (512) 555-0199', c: 'x,"y"' }])).toBe('a,b,c\r\n"\'=HYPERLINK(""x"")",+1 (512) 555-0199,"x,""y"""\r\n'));
