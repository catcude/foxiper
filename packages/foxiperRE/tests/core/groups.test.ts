import { afterEach, beforeEach, expect, test } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { previewImport } from '../../src/core/csv.ts';
import { MIGRATIONS } from '../../src/core/db.ts';
import { seasonIdeas } from '../../src/core/model/skills.ts';
import { Store } from '../../src/core/store.ts';
import { todayView } from '../../src/core/today.ts';
import { identity, makeDesk, type Made } from '../fixtures/desk.ts';

let m: Made;
beforeEach(async () => { m = await makeDesk(); identity(m); m.store.saveSettings({ mailAddress: 'PO Box 100, Round Rock, TX 78664' }); });
afterEach(async () => { m.store.close(); await m.ollama.close(); });
const add = (name: string, email = `${name.split(' ')[0]!.toLowerCase()}@example.com`, ok = true) => {
  const c = m.store.addContact({ name, email });
  if (ok) m.store.setPermission(c.id, 'email', 'yes', '2026-01-02', 'Said yes at closing');
  return c.id;
};
const group = (name: string, ids: number[], everyDays?: number | null) => { const g = m.store.saveGroup({ name, everyDays }); ids.forEach(id => m.store.setMember(g.id, id, true)); return g.id; };

test('data from the first version opens with everything still there', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'fre-')), 'old.db'), db = new DatabaseSync(file);
  db.exec(MIGRATIONS[0]!); db.exec(`PRAGMA user_version = 1; INSERT INTO contacts (name, created_at) VALUES ('Elena Garcia', '2026-01-01'); INSERT INTO drafts (type, contact_id, body, created_at, updated_at) VALUES ('letter', 1, 'Hi', 'x', 'x')`); db.close();
  const s = new Store(file);
  expect(s.contacts()[0]).toMatchObject({ name: 'Elena Garcia', address: '' }); expect(s.drafts()[0]).toMatchObject({ body: 'Hi', groupId: null, sentAt: null });
  s.close();
});
test('groups are named for what people did, not who they are', () => {
  for (const n of ['Young families', 'Hispanic buyers', 'Empty nesters']) expect(() => m.store.saveGroup({ name: n }), n).toThrow();
  for (const n of ['Renters', 'Buyers in Round Rock', 'Homeowners', 'Past clients 2025']) expect(m.store.saveGroup({ name: n }).name).toBe(n);
  expect(() => m.store.saveGroup({ name: 'renters' })).toThrow(/already/);
});
test('a group email goes only to people who agreed, and says who was left out', () => {
  const yes = add('Ana One'), no = add('Bo Two'), dnc = add('Cy Three'), un = add('Di Four', undefined, false), none = add('Ed Five', ''), refused = add('Flo Six');
  add('Outside Olga');
  const g = group('Homeowners', [yes, no, dnc, un, none, refused]);
  m.store.setContactLimits(no, { optedOut: true }); m.store.setContactLimits(dnc, { doNotContact: true }); m.store.setPermission(refused, 'email', 'no', null, null);
  const r = m.store.recipients(g);
  expect(r.to.map(x => x.id)).toEqual([yes]);
  expect(Object.fromEntries(r.out.map(o => [o.id, o.why]))).toEqual({ [no]: 'opted_out', [dnc]: 'opted_out', [un]: 'permission', [none]: 'no_email', [refused]: 'refused' });
});
test('group email, start to finish', async () => {
  const a = add('Ana One'), b = add('Bo Two'), g = group('Homeowners', [a, b]);
  let v = await m.desk.draftGroup(g, 'Getting pipes ready for a freeze');
  expect(m.ollama.asked[0]!.input).toMatchObject({ audience: 'Homeowners', month: 'January' });
  expect(JSON.stringify(m.ollama.asked)).not.toMatch(/Ana|example\.com/);                 // the model never sees who gets it
  expect(v.check.blocks).toEqual([]);
  expect(v.signature).toContain('Sample Oak Realty LLC'); expect(v.signature).toContain('PO Box 100'); expect(v.signature).toMatch(/Reply "stop"/);
  expect(() => m.desk.markSent(v.id)).toThrow();
  m.desk.approve(v.id, v.body);
  m.store.setContactLimits(b, { optedOut: true });                                        // changed her mind after approval
  expect(m.desk.release(v.id)).toMatchObject({ to: '', bcc: ['ana@example.com'] });
  v = m.desk.markSent(v.id); m.desk.markSent(v.id);
  expect(m.store.interactions(a)).toMatchObject([{ kind: 'email', toGroup: true, summary: 'Sent "Before the next freeze"' }]); expect(m.store.interactions(b)).toEqual([]);
  expect(m.store.getContact(a).lastContact).toBeNull();                                   // a mass email isn't a conversation
  expect(todayView(m.store).reach.done).toBe(0);
});
test('what stops a group email', async () => {
  const a = add('Ana One'), g = group('Homeowners', [a]), v = await m.desk.draftGroup(g, 'Freeze');
  const codes = (body?: string) => m.desk.view(body ? m.store.updateDraft(v.id, { body }) : m.store.getDraft(v.id)).check.blocks.map(b => b.code);
  m.store.saveSettings({ mailAddress: '' }); expect(codes()).toEqual(['mail_address']);
  m.store.saveSettings({ mailAddress: 'PO Box 100' });
  m.store.setPermission(a, 'email', 'no', null, null); expect(codes()).toEqual(['no_recipients']);
  m.store.setPermission(a, 'email', 'yes', '2026-01-02', 'x');
  expect(codes('Rates fell to 5.2% so call me.')).toEqual(expect.arrayContaining(['number', 'review_needed']));
  expect(codes('Great for young families in a safe neighborhood.')).toContain('fair_housing');
});
test('one press logs a touch, and undo puts things back', () => {
  const c = m.store.addContact({ name: 'Ana One', lastContact: '2025-10-01' });
  const r = m.store.logTouch(c.id, 'visit');
  expect(m.store.getContact(c.id).lastContact).toBe('2026-01-05'); expect(todayView(m.store).reach.done).toBe(1);
  m.store.undoTouch(r.id, r.before);
  expect(m.store.getContact(c.id).lastContact).toBe('2025-10-01'); expect(m.store.interactions(c.id)).toEqual([]);
  expect(() => m.store.logTouch(c.id, 'call', '2026-02-01')).toThrow(/future/);
});
test('the weekly list is short, follows her groups, and shrinks as she reaches people', () => {
  const ids = Array.from({ length: 9 }, (_, i) => m.store.addContact({ name: `Person ${i}`, lastContact: '2025-07-01' }).id);
  const stranger = m.store.addContact({ name: 'Old Import', lastContact: '2020-01-01' }).id;
  const soon = m.store.addContact({ name: 'Sooner Sam', lastContact: '2025-12-01' }).id;
  group('Homeowners', ids); group('Hot buyers', [soon], 14); group('Renters', [ids[8]!], 30);
  const names = () => todayView(m.store).queue.map(q => q.contactId);
  expect(names()).toHaveLength(5); expect(names()[0]).toBe(ids[8]); expect(names()[1]).toBe(soon); expect(names()).not.toContain(stranger);
  expect(todayView(m.store).queue[1]!.reason).toBe('Last contact 35 days ago. You planned on every 14');
  m.store.logTouch(soon, 'call'); m.store.logTouch(ids[0]!, 'letter');
  expect(names()).toHaveLength(3); expect(todayView(m.store).reach).toMatchObject({ goal: 5, done: 2 });
  m.store.saveSettings({ weeklyReach: 0 }); expect(names()).toEqual([]);
  m.store.addTask({ title: 'send survey', kind: 'promise', contactId: stranger }); expect(names()).toEqual([stranger]);   // promises always show
});
test('a letter needs no email permission, but a no is still a no', async () => {
  const c = m.store.addContact({ name: 'Ana One' });
  const v = await m.desk.draftFollowUp(c.id, 'Say hello', { channel: 'letter' });
  expect(v).toMatchObject({ type: 'letter', subject: '' }); expect(v.check.blocks).toEqual([]);
  m.desk.approve(v.id, v.body); m.desk.release(v.id); m.desk.markSent(v.id);
  expect(m.store.interactions(c.id)[0]).toMatchObject({ kind: 'letter', summary: 'Sent a letter' }); expect(m.store.getContact(c.id).lastContact).toBe('2026-01-05');
  m.store.setContactLimits(c.id, { optedOut: true });
  expect(m.desk.view(m.store.getDraft(v.id)).check.blocks.map(b => b.code)).toEqual(['opted_out']);
});
test('Contacts app export: names and numbers in, birthdays, family and notes out', () => {
  const card = 'BEGIN:VCARD\r\nVERSION:3.0\r\nN:Garcia;Elena;;;\r\nFN:Elena Garcia\r\nitem1.EMAIL;type=INTERNET;type=pref:elena@example.com\r\nTEL;type=CELL;type=VOICE:(512) 555-0118\r\nADR;type=HOME;type=pref:;;12 Long Sample\r\n  St\\, Unit 2;Austin;TX;78701;United States\r\nBDAY:1970-01-01\r\nitem2.X-ABRELATEDNAMES:Marco\r\nNOTE:has two kids\r\nEND:VCARD\r\nBEGIN:VCARD\r\nVERSION:3.0\r\nFN:Bo Two\r\nEND:VCARD\r\n';
  const r = previewImport(card, []);
  expect(r.rows).toMatchObject([{ name: 'Elena Garcia', email: 'elena@example.com', phone: '(512) 555-0118', address: '12 Long Sample St, Unit 2, Austin, TX 78701' }, { name: 'Bo Two', phone: '', email: '' }]);
  expect(JSON.stringify(r)).not.toMatch(/1970|kids|Marco/);
});
test('every month has ideas', () => { for (let n = 1; n <= 12; n++) { const i = seasonIdeas(n); expect(i.email.length && i.drop.length, String(n)).toBeGreaterThan(1); } });
test('a blank the model left behind stops approval, and its goodbye is dropped', async () => {
  // Both came from qwen3:8b on a real run.
  m.ollama.replies.group = () => ({ subject: 'Keep pipes safe', body: 'Hi there,\n\nCover outside faucets.\n\nTake care,\n[Agent Name]' });
  const v = await m.desk.draftGroup(group('Homeowners', [add('Ana One')]), 'Freeze');
  expect(v.body).toBe('Hi there,\n\nCover outside faucets.');
  expect(m.desk.view(m.store.updateDraft(v.id, { body: 'Hi [first name], cover the faucets.' })).check.blocks.map(b => b.quote)).toContain('[first name]');
});
