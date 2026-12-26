import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { isDay, isoDay } from './dates.ts';
import { openDb, transaction } from './db.ts';
import { fairHousing } from './gate/fairhousing.ts';
import { scanSensitive } from './gate/sensitive.ts';
import {
  UserError, type Channel, type Contact, type Draft, type Fact, type Group, type Interaction, type Listing, type Permission,
  type PermissionStatus, type PropertyDetail, type Proposal, type Recipients, type Settings, type Side, type Task, type Touch, TOUCHES,
} from './types.ts';

type Row = Record<string, any>;
const CHANNELS: Channel[] = ['call', 'text', 'email'];

export const DEFAULT_SETTINGS: Settings = {
  agentName: '', licensedName: '', teamName: '', phone: '', email: '', website: '', mailAddress: '', weeklyReach: 5, brokerName: '', brokerConfirmedAt: null,
  mlsName: '', mlsLimit: 1024, mlsBrokerInRemarks: 'forbidden', writingSamples: [],
  brokerAiAnswer: { text: '', date: null }, mlsAiAnswer: { text: '', date: null },
  modelUrl: 'http://127.0.0.1:11434', modelName: '', lastOpenedDay: null,
};

/** Reads and writes. Nothing here decides whether something may be sent; that is gate/evaluate.ts. */
export class Store {
  db: DatabaseSync;
  constructor(public file: string, public clock: () => Date = () => new Date()) { this.db = openDb(file); }
  close() { this.db.close(); }
  now() { return this.clock().toISOString(); }
  today() { return isoDay(this.clock()); }
  tx<T>(fn: () => T): T { return transaction(this.db, fn); }

  all(sql: string, ...p: SQLInputValue[]): Row[] { return this.db.prepare(sql).all(...p) as Row[]; }
  one(sql: string, ...p: SQLInputValue[]): Row | undefined { return this.db.prepare(sql).get(...p) as Row | undefined; }
  run(sql: string, ...p: SQLInputValue[]) { return this.db.prepare(sql).run(...p); }
  insert(table: string, row: Record<string, SQLInputValue>): number {
    const k = Object.keys(row);
    return Number(this.run(`INSERT INTO ${table} (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`, ...Object.values(row)).lastInsertRowid);
  }
  /** `cols` maps the fields a caller may change to their columns. Anything else in the patch is ignored. */
  patch(table: string, id: number, patch: Row, cols: Record<string, string>) {
    const k = Object.keys(patch).filter(x => cols[x] && patch[x] !== undefined);
    if (!k.length) return;
    const val = (v: any): SQLInputValue => typeof v === 'boolean' ? +v : v !== null && typeof v === 'object' ? JSON.stringify(v) : v;
    this.run(`UPDATE ${table} SET ${k.map(x => `${cols[x]} = ?`).join(', ')} WHERE id = ?`, ...k.map(x => val(patch[x])), id);
  }

  /** Refuses text that states something about a person this app must never keep. */
  guard(...texts: (string | null | undefined)[]) {
    const hits = texts.flatMap(t => t ? scanSensitive(t) : []);
    if (hits.length) throw new UserError(`I can’t keep ${[...new Set(hits.map(h => h.what))].join(' or ')}. Take out "${hits[0]!.quote}" and save again.`, 'sensitive');
  }
  day(v: string | null | undefined, what: string) {
    if (v && !isDay(v)) throw new UserError(`${what} isn’t a real date.`);
    return v || null;
  }

  // ---- settings
  settings(): Settings {
    const saved = Object.fromEntries(this.all('SELECT key, value FROM settings').map(r => [r.key, JSON.parse(r.value)]));
    return { ...DEFAULT_SETTINGS, ...saved };
  }
  saveSettings(patch: Partial<Settings>): Settings {
    const cur = this.settings(), next = { ...patch };
    delete next.brokerConfirmedAt;
    if (next.brokerName !== undefined) next.brokerName = next.brokerName.trim();
    this.tx(() => {
      for (const [k, v] of Object.entries(next)) if (k in DEFAULT_SETTINGS && v !== undefined) this.setting(k, v);
      if (next.brokerName !== undefined && next.brokerName !== cur.brokerName) this.setting('brokerConfirmedAt', null);
    });
    return this.settings();
  }
  setting(key: string, value: unknown) {
    this.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
  }
  confirmBroker(name: string): Settings {
    if (!name.trim() || name.trim() !== this.settings().brokerName) throw new UserError('Save the broker’s name first, then confirm it.');
    this.setting('brokerConfirmedAt', this.now());
    return this.settings();
  }

  // ---- contacts
  private contact(r: Row, perms: Row[]): Contact {
    const permissions = Object.fromEntries(CHANNELS.map(ch => {
      const p = perms.find(x => x.contact_id === r.id && x.channel === ch);
      return [ch, { channel: ch, status: p?.status ?? 'unknown', obtainedAt: p?.obtained_at ?? null, source: p?.source ?? null } satisfies Permission];
    })) as Record<Channel, Permission>;
    return {
      id: r.id, name: r.name, role: r.role, phone: r.phone, email: r.email, address: r.address, source: r.source, buyerStage: r.buyer_stage, sellerStage: r.seller_stage,
      nextStep: r.next_step, nextStepDue: r.next_step_due, lastContact: r.last_contact, optedOut: !!r.opted_out, doNotContact: !!r.do_not_contact,
      createdAt: r.created_at, permissions,
    };
  }
  contacts(): Contact[] {
    const perms = this.all('SELECT * FROM permissions');
    return this.all('SELECT * FROM contacts ORDER BY name COLLATE NOCASE').map(r => this.contact(r, perms));
  }
  getContact(id: number): Contact {
    const r = this.one('SELECT * FROM contacts WHERE id = ?', id);
    if (!r) throw new UserError('That person isn’t in People any more.', 'not_found');
    return this.contact(r, this.all('SELECT * FROM permissions WHERE contact_id = ?', id));
  }
  addContact(c: Partial<Contact> & { name: string }): Contact {
    if (!c.name?.trim()) throw new UserError('Add a name first.');
    this.guard(c.name, c.nextStep, c.source, c.buyerStage, c.sellerStage);
    const id = this.insert('contacts', {
      name: c.name.trim(), role: c.role ?? 'other', phone: c.phone?.trim() ?? '', email: c.email?.trim() ?? '', address: c.address?.trim() ?? '', source: c.source ?? '',
      buyer_stage: c.buyerStage ?? '', seller_stage: c.sellerStage ?? '', next_step: c.nextStep ?? '', next_step_due: this.day(c.nextStepDue, 'The next step date'),
      last_contact: this.day(c.lastContact, 'The last contact date'), created_at: this.now(),
    });
    return this.getContact(id);
  }
  updateContact(id: number, p: Partial<Contact>): Contact {
    if (p.name !== undefined && !p.name.trim()) throw new UserError('A name can’t be blank.');
    this.guard(p.name, p.nextStep, p.source, p.buyerStage, p.sellerStage);
    if (p.nextStepDue !== undefined) p = { ...p, nextStepDue: this.day(p.nextStepDue, 'The next step date') };
    this.patch('contacts', id, p, {
      name: 'name', role: 'role', phone: 'phone', email: 'email', address: 'address', source: 'source', buyerStage: 'buyer_stage', sellerStage: 'seller_stage',
      nextStep: 'next_step', nextStepDue: 'next_step_due',
    });
    return this.getContact(id);
  }
  deleteContact(id: number) {
    this.tx(() => {
      // Homes a buyer toured or bid on say something about that buyer, so they go too. A deal stays: it is a business record.
      for (const t of ['showings', 'offers']) this.run(`DELETE FROM ${t} WHERE contact_id = ? AND property_id IS NULL`, id);
      this.run('DELETE FROM contacts WHERE id = ?', id);
    });
  }

  setPermission(id: number, channel: Channel, status: PermissionStatus, obtainedAt: string | null, source: string | null): Contact {
    if (!CHANNELS.includes(channel) || !['unknown', 'yes', 'no'].includes(status)) throw new UserError('That isn’t a permission I know.');
    if (status === 'yes' && (!isDay(obtainedAt) || !source?.trim())) throw new UserError('Record the date and how they agreed.');
    if (status === 'yes' && obtainedAt! > this.today()) throw new UserError('That date is in the future.');
    this.getContact(id);
    this.tx(() => {
      this.run(`INSERT INTO permissions (contact_id, channel, status, obtained_at, source) VALUES (?,?,?,?,?)
        ON CONFLICT(contact_id, channel) DO UPDATE SET status=excluded.status, obtained_at=excluded.obtained_at, source=excluded.source`,
        id, channel, status, obtainedAt, source?.trim() || null);
      this.logPermission(id, channel, status, obtainedAt, source);
    });
    return this.getContact(id);
  }
  setContactLimits(id: number, limits: { optedOut?: boolean; doNotContact?: boolean }): Contact {
    this.tx(() => {
      this.patch('contacts', id, limits, { optedOut: 'opted_out', doNotContact: 'do_not_contact' });
      for (const [k, v] of Object.entries(limits)) this.logPermission(id, k, v ? 'on' : 'off', null, null);
    });
    return this.getContact(id);
  }
  private logPermission(id: number, what: string, value: string, obtainedAt: string | null, source: string | null) {
    this.insert('permission_log', { contact_id: id, what, value, obtained_at: obtainedAt, source, at: this.now() });
  }
  permissionLog(id: number) { return this.all('SELECT what, value, obtained_at AS obtainedAt, source, at FROM permission_log WHERE contact_id = ? ORDER BY id DESC', id); }

  // ---- conversations
  interactions(contactId: number): Interaction[] {
    return this.all('SELECT * FROM interactions WHERE contact_id = ? ORDER BY happened_at DESC, id DESC', contactId).map(r => ({
      id: r.id, contactId: r.contact_id, side: r.side, kind: r.kind, happenedAt: r.happened_at, rawNote: r.raw_note, summary: r.summary, stated: JSON.parse(r.stated), toGroup: !!r.to_group,
    }));
  }
  addInteraction(i: Omit<Interaction, 'id' | 'happenedAt' | 'toGroup'> & { happenedAt?: string; toGroup?: boolean }): number {
    this.guard(i.rawNote, i.summary, ...i.stated);
    const day = this.day(i.happenedAt, 'The conversation date') ?? this.today();
    return this.tx(() => {
      const id = this.insert('interactions', { contact_id: i.contactId, side: i.side, kind: i.kind, happened_at: day, raw_note: i.rawNote, summary: i.summary, stated: JSON.stringify(i.stated), to_group: +!!i.toGroup });
      if (i.kind !== 'note' && !i.toGroup) this.run('UPDATE contacts SET last_contact = ? WHERE id = ? AND (last_contact IS NULL OR last_contact < ?)', day, i.contactId, day);
      return id;
    });
  }

  /** One press instead of a note. `before` lets her take a wrong press back. */
  logTouch(contactId: number, kind: Touch, day?: string | null): { id: number; before: string | null } {
    if (!TOUCHES.includes(kind)) throw new UserError('That isn’t something I can log.');
    if (day && day > this.today()) throw new UserError('That date is in the future.');
    const before = this.getContact(contactId).lastContact;
    return { id: this.addInteraction({ contactId, side: null, kind, rawNote: '', summary: '', stated: [], happenedAt: day ?? undefined }), before };
  }
  undoTouch(id: number, before: string | null) {
    const i = this.one(`SELECT contact_id FROM interactions WHERE id = ? AND raw_note = '' AND summary = ''`, id);
    if (!i) return;
    this.tx(() => { this.run('DELETE FROM interactions WHERE id = ?', id); this.run('UPDATE contacts SET last_contact = ? WHERE id = ?', this.day(before, 'The last contact date'), i.contact_id); });
  }
  /** People she was personally in touch with since a day. Group emails don't count. */
  reachedSince(day: string): Set<number> {
    return new Set(this.all(`SELECT DISTINCT contact_id AS id FROM interactions WHERE happened_at >= ? AND kind <> 'note' AND to_group = 0`, day).map(r => r.id));
  }

  // ---- groups
  groups(): Group[] {
    return this.all('SELECT g.*, (SELECT count(*) FROM group_members m WHERE m.group_id = g.id) AS n FROM groups g ORDER BY g.name COLLATE NOCASE').map(r => ({ id: r.id, name: r.name, everyDays: r.every_days, members: r.n }));
  }
  getGroup(id: number): Group {
    const g = this.groups().find(x => x.id === id);
    if (!g) throw new UserError('That group is gone.', 'not_found');
    return g;
  }
  saveGroup(g: { id?: number; name: string; everyDays?: number | null }): Group {
    const name = g.name?.trim();
    if (!name) throw new UserError('Give the group a name.');
    this.guard(name);
    // A list of people sorted by who they are is a fair-housing problem before a word is written to them.
    if (fairHousing(name).blocks.length) throw new UserError('Name the group for what they did or asked for, such as "Renters" or "Buyers in Round Rock", not for what kind of people they are.', 'fair_housing');
    if (this.groups().some(x => x.id !== g.id && x.name.toLowerCase() === name.toLowerCase())) throw new UserError(`You already have a group called ${name}.`);
    const every = g.everyDays === undefined ? 90 : g.everyDays;
    if (every !== null && !(Number.isInteger(every) && every >= 7 && every <= 730)) throw new UserError('Pick somewhere between a week and two years.');
    if (!g.id) return this.getGroup(this.insert('groups', { name, every_days: every, created_at: this.now() }));
    this.patch('groups', g.id, { name, everyDays: g.everyDays }, { name: 'name', everyDays: 'every_days' });
    return this.getGroup(g.id);
  }
  deleteGroup(id: number) { this.run('DELETE FROM groups WHERE id = ?', id); }
  setMember(groupId: number, contactId: number, on: boolean) {
    this.getGroup(groupId); this.getContact(contactId);
    this.run(on ? 'INSERT OR IGNORE INTO group_members (group_id, contact_id) VALUES (?, ?)' : 'DELETE FROM group_members WHERE group_id = ? AND contact_id = ?', groupId, contactId);
  }
  memberIds(groupId: number): number[] { return this.all('SELECT contact_id AS id FROM group_members WHERE group_id = ?', groupId).map(r => r.id); }
  groupsOf(contactId: number): number[] { return this.all('SELECT group_id AS id FROM group_members WHERE contact_id = ?', contactId).map(r => r.id); }
  /** How often she wants to be in touch with each person: the shortest gap among their groups. */
  rhythms(): Map<number, number> {
    return new Map(this.all('SELECT m.contact_id AS id, min(g.every_days) AS n FROM group_members m JOIN groups g ON g.id = m.group_id WHERE g.every_days IS NOT NULL GROUP BY m.contact_id').map(r => [r.id, r.n]));
  }
  /** Who a group email may go to today, and why anyone is left out. */
  recipients(groupId: number): Recipients {
    const ids = new Set(this.memberIds(groupId)), out: Recipients = { to: [], out: [] };
    for (const c of this.contacts()) {
      if (!ids.has(c.id)) continue;
      const p = c.permissions.email.status, valid = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(c.email);
      const why = c.optedOut || c.doNotContact ? 'opted_out' : p === 'no' ? 'refused' : !valid ? 'no_email' : p !== 'yes' ? 'permission' : null;
      if (why) out.out.push({ id: c.id, name: c.name, why }); else if (!out.to.some(t => t.email.toLowerCase() === c.email.toLowerCase())) out.to.push({ id: c.id, name: c.name, email: c.email });
    }
    return out;
  }

  // ---- tasks
  tasks(where = 't.done_at IS NULL', ...p: SQLInputValue[]): Task[] {
    return this.all(`SELECT t.*, c.name AS contact_name FROM tasks t LEFT JOIN contacts c ON c.id = t.contact_id WHERE ${where} ORDER BY t.due IS NULL, t.due, t.id`, ...p).map(r => ({
      id: r.id, title: r.title, due: r.due, kind: r.kind, contactId: r.contact_id, contactName: r.contact_name, propertyId: r.property_id, side: r.side, doneAt: r.done_at, createdAt: r.created_at,
    }));
  }
  addTask(t: { title: string; due?: string | null; kind?: Task['kind']; contactId?: number | null; propertyId?: number | null; side?: Side | null }): number {
    if (!t.title?.trim()) throw new UserError('Give the task a few words.');
    this.guard(t.title);
    return this.insert('tasks', { title: t.title.trim(), due: this.day(t.due, 'The due date'), kind: t.kind ?? 'todo', contact_id: t.contactId ?? null, property_id: t.propertyId ?? null, side: t.side ?? null, created_at: this.now() });
  }
  updateTask(id: number, p: { title?: string; due?: string | null; done?: boolean }) {
    if (p.title !== undefined) this.guard(p.title);
    if (p.due) this.day(p.due, 'The due date');
    this.patch('tasks', id, p, { title: 'title', due: 'due' });
    if (p.done !== undefined) this.run('UPDATE tasks SET done_at = ? WHERE id = ?', p.done ? this.now() : null, id);
  }
  deleteTask(id: number) { this.run('DELETE FROM tasks WHERE id = ?', id); }

  // ---- properties
  properties(): PropertyDetail[] { return this.all('SELECT id FROM properties ORDER BY id DESC').map(r => this.getProperty(r.id)); }
  getProperty(id: number): PropertyDetail {
    const r = this.one('SELECT * FROM properties WHERE id = ?', id), l = this.one('SELECT * FROM listings WHERE property_id = ?', id);
    if (!r || !l) throw new UserError('That property isn’t in Listings any more.', 'not_found');
    return {
      id: r.id, address: r.address, city: r.city, zip: r.zip, createdAt: r.created_at,
      facts: this.all('SELECT * FROM facts WHERE property_id = ? ORDER BY id', id).map(f => ({ id: f.id, propertyId: id, key: f.key, label: f.label, value: f.value, source: f.source, verified: !!f.verified })),
      listing: { id: l.id, propertyId: id, status: l.status, otherBroker: l.other_broker, otherBrokerPermission: !!l.other_broker_permission, agreementEnd: l.agreement_end, closingDate: l.closing_date, sellerId: l.seller_id },
    };
  }
  addProperty(p: { address: string; city?: string; zip?: string }): PropertyDetail {
    if (!p.address?.trim()) throw new UserError('Add the address first.');
    const id = this.tx(() => {
      const pid = this.insert('properties', { address: p.address.trim(), city: p.city?.trim() ?? '', zip: p.zip?.trim() ?? '', created_at: this.now() });
      this.insert('listings', { property_id: pid });
      return pid;
    });
    return this.getProperty(id);
  }
  deleteProperty(id: number) { this.run('DELETE FROM properties WHERE id = ?', id); }
  saveFact(f: Omit<Fact, 'id'> & { id?: number }): PropertyDetail {
    if (!f.label?.trim() || !f.value?.trim()) throw new UserError('A fact needs a name and a value.');
    const key = f.key || f.label.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    if (f.id) {
      const old = this.one('SELECT label, value FROM facts WHERE id = ?', f.id);
      // Changing what a fact says means it has to be checked again.
      const verified = old && (old.value !== f.value.trim() || old.label !== f.label.trim()) ? false : f.verified;
      this.patch('facts', f.id, { label: f.label.trim(), value: f.value.trim(), source: f.source, verified }, { label: 'label', value: 'value', source: 'source', verified: 'verified' });
    } else this.insert('facts', { property_id: f.propertyId, key, label: f.label.trim(), value: f.value.trim(), source: f.source, verified: +!!f.verified });
    return this.getProperty(f.propertyId);
  }
  deleteFact(id: number) { this.run('DELETE FROM facts WHERE id = ?', id); }
  updateListing(propertyId: number, p: Partial<Listing>): PropertyDetail {
    this.day(p.agreementEnd, 'The agreement end date'); this.day(p.closingDate, 'The closing date');
    this.patch('listings', this.getProperty(propertyId).listing.id, p, {
      status: 'status', otherBroker: 'other_broker', otherBrokerPermission: 'other_broker_permission', agreementEnd: 'agreement_end', closingDate: 'closing_date', sellerId: 'seller_id',
    });
    return this.getProperty(propertyId);
  }

  // ---- drafts
  private draft(r: Row): Draft {
    return {
      id: r.id, type: r.type, purpose: r.purpose, contactId: r.contact_id, propertyId: r.property_id, groupId: r.group_id, subject: r.subject, body: r.body,
      citations: JSON.parse(r.citations), confirmed: JSON.parse(r.confirmed), review: r.review ? JSON.parse(r.review) : null, skill: r.skill, skillVersion: r.skill_version,
      status: r.status, approvedBy: r.approved_by, approvedAt: r.approved_at, approvedHash: r.approved_hash, usedAt: r.used_at, sentAt: r.sent_at, createdAt: r.created_at, updatedAt: r.updated_at,
    };
  }
  drafts(filter: { contactId?: number; propertyId?: number; groupId?: number } = {}): Draft[] {
    const [w, p] = filter.contactId ? ['WHERE contact_id = ?', [filter.contactId]] : filter.propertyId ? ['WHERE property_id = ?', [filter.propertyId]] : filter.groupId ? ['WHERE group_id = ?', [filter.groupId]] : ['', []];
    return this.all(`SELECT * FROM drafts ${w} ORDER BY id DESC`, ...p).map(r => this.draft(r));
  }
  getDraft(id: number): Draft {
    const r = this.one('SELECT * FROM drafts WHERE id = ?', id);
    if (!r) throw new UserError('That draft is gone.', 'not_found');
    return this.draft(r);
  }
  addDraft(d: Pick<Draft, 'type' | 'purpose' | 'contactId' | 'propertyId' | 'subject' | 'body'> & Partial<Pick<Draft, 'groupId' | 'citations' | 'skill' | 'skillVersion'>>): Draft {
    const at = this.now();
    return this.getDraft(this.insert('drafts', {
      type: d.type, purpose: d.purpose, contact_id: d.contactId, property_id: d.propertyId, group_id: d.groupId ?? null, subject: d.subject, body: d.body, citations: JSON.stringify(d.citations ?? []),
      skill: d.skill ?? '', skill_version: d.skillVersion ?? '', created_at: at, updated_at: at,
    }));
  }
  /** Any change to what a draft says or who it is for takes the approval away. */
  updateDraft(id: number, p: Partial<Pick<Draft, 'subject' | 'body' | 'purpose' | 'confirmed'>>): Draft {
    const d = this.getDraft(id);
    const changed = (['subject', 'body', 'purpose'] as const).some(k => p[k] !== undefined && p[k] !== d[k]) || (p.confirmed && JSON.stringify(p.confirmed) !== JSON.stringify(d.confirmed));
    if (!changed) return d;
    this.tx(() => {
      this.patch('drafts', id, { ...p, updatedAt: this.now() }, { subject: 'subject', body: 'body', purpose: 'purpose', confirmed: 'confirmed', updatedAt: 'updated_at' });
      this.unapprove(id);
    });
    return this.getDraft(id);
  }
  unapprove(id: number) { this.run(`UPDATE drafts SET status = 'draft', approved_by = NULL, approved_at = NULL, approved_hash = NULL, used_at = NULL, sent_at = NULL WHERE id = ?`, id); }
  approve(id: number, by: string, hash: string) { this.run(`UPDATE drafts SET status = 'approved', approved_by = ?, approved_at = ?, approved_hash = ? WHERE id = ?`, by, this.now(), hash, id); }
  setReview(id: number, review: Draft['review']) { this.run('UPDATE drafts SET review = ? WHERE id = ?', JSON.stringify(review), id); }
  markUsed(id: number) { this.run('UPDATE drafts SET used_at = ? WHERE id = ?', this.now(), id); }
  markSent(id: number) { this.run('UPDATE drafts SET sent_at = ? WHERE id = ?', this.now(), id); }
  deleteDraft(id: number) { this.run('DELETE FROM drafts WHERE id = ?', id); }

  // ---- proposals waiting for her
  proposals(): Proposal[] { return this.all('SELECT * FROM proposals ORDER BY id').map(r => ({ ...JSON.parse(r.data), id: r.id })); }
  addProposal(p: Proposal): Proposal { return { ...p, id: this.insert('proposals', { data: JSON.stringify(p), created_at: this.now() }) }; }
  deleteProposal(id: number) { this.run('DELETE FROM proposals WHERE id = ?', id); }
}
