import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { toCsv } from './csv.ts';
import { MIGRATIONS } from './db.ts';
import { Store } from './store.ts';
import { UserError } from './types.ts';

const KEEP = 14;
const DAILY = /^daily-\d{4}-\d{2}-\d{2}\.db$/;
const ANY = /^(?:daily-\d{4}-\d{2}-\d{2}|manual-[\dT-]+|before-restore-[\dT-]+)\.db$/;

export interface BackupInfo { name: string; at: string; size: number; kind: 'daily' | 'manual' | 'before-restore' }

export function listBackups(dir: string): BackupInfo[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f => ANY.test(f)).map(name => {
    const st = statSync(join(dir, name));
    return { name, at: st.mtime.toISOString(), size: st.size, kind: name.startsWith('daily') ? 'daily' as const : name.startsWith('manual') ? 'manual' as const : 'before-restore' as const };
  }).sort((a, b) => b.at.localeCompare(a.at));
}

/** Written under a temporary name first, so an interrupted copy never looks like a good backup. */
async function write(store: Store, dir: string, name: string): Promise<string> {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = join(dir, `.${name}.partial`);
  rmSync(tmp, { force: true });
  await backup(store.db, tmp);
  verify(tmp);
  renameSync(tmp, join(dir, name));
  return name;
}
const stamp = (d: Date) => d.toISOString().slice(0, 19).replace(/:/g, '-');

export async function dailyBackup(store: Store, dir: string): Promise<string | null> {
  const name = `daily-${store.today()}.db`;
  if (existsSync(join(dir, name))) return null;
  await write(store, dir, name);
  readdirSync(dir).filter(f => DAILY.test(f)).sort().reverse().slice(KEEP).forEach(f => rmSync(join(dir, f)));
  return name;
}
export const manualBackup = (store: Store, dir: string) => write(store, dir, `manual-${stamp(store.clock())}.db`);

function verify(file: string) {
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const ok = (db.prepare('PRAGMA integrity_check').get() as Record<string, string>).integrity_check;
    const v = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    db.prepare('SELECT count(*) FROM contacts').get();
    if (ok !== 'ok' || v < 1 || v > MIGRATIONS.length) throw new Error('bad');
  } catch { throw new UserError('That backup is damaged or from a newer version, so nothing was changed.'); }
  finally { db?.close(); }
}

/** Replaces the live data with a backup, keeping a copy of what was there. Returns the reopened store. */
export async function restore(store: Store, dir: string, name: string): Promise<Store> {
  if (!ANY.test(name) || !existsSync(join(dir, name))) throw new UserError('I can’t find that backup.');
  const from = join(dir, name), { file, clock } = store;
  // Someone who opted out after this backup was made has still opted out.
  const refusals = store.contacts().filter(c => c.optedOut || c.doNotContact || Object.values(c.permissions).some(p => p.status === 'no'));
  verify(from);
  await write(store, dir, `before-restore-${stamp(clock())}.db`);
  copyFileSync(from, `${file}.incoming`);
  store.close();
  for (const ext of ['-wal', '-shm']) rmSync(file + ext, { force: true });
  renameSync(`${file}.incoming`, file);
  const next = new Store(file, clock);
  const restored = new Map(next.contacts().map(c => [c.id, c]));
  for (const r of refusals) {
    const c = restored.get(r.id);
    if (!c || c.name !== r.name) continue;
    if ((r.optedOut && !c.optedOut) || (r.doNotContact && !c.doNotContact)) next.setContactLimits(c.id, { optedOut: c.optedOut || r.optedOut, doNotContact: c.doNotContact || r.doNotContact });
    for (const p of Object.values(r.permissions)) if (p.status === 'no' && c.permissions[p.channel].status !== 'no') next.setPermission(c.id, p.channel, 'no', p.obtainedAt, p.source);
  }
  return next;
}

export function exportCsv(store: Store, dir: string): string[] {
  mkdirSync(dir, { recursive: true });
  const tables: Record<string, string> = {
    contacts: `SELECT c.id, c.name, c.role, c.phone, c.email, c.address, (SELECT group_concat(g.name, '; ') FROM group_members m JOIN groups g ON g.id=m.group_id WHERE m.contact_id=c.id) AS groups, c.source, c.buyer_stage, c.seller_stage, c.next_step, c.next_step_due, c.last_contact,
      c.opted_out, c.do_not_contact, ${['call', 'text', 'email'].map(ch => `(SELECT status FROM permissions p WHERE p.contact_id=c.id AND channel='${ch}') AS ${ch}_permission,
      (SELECT obtained_at FROM permissions p WHERE p.contact_id=c.id AND channel='${ch}') AS ${ch}_date, (SELECT source FROM permissions p WHERE p.contact_id=c.id AND channel='${ch}') AS ${ch}_how`).join(', ')} FROM contacts c`,
    conversations: 'SELECT i.id, c.name AS contact, i.side, i.kind, i.happened_at, i.raw_note, i.summary, i.stated FROM interactions i JOIN contacts c ON c.id = i.contact_id',
    tasks: 'SELECT t.id, t.title, t.due, t.kind, c.name AS contact, t.side, t.done_at FROM tasks t LEFT JOIN contacts c ON c.id = t.contact_id',
    property_facts: 'SELECT p.address, p.city, p.zip, f.label, f.value, f.source, f.verified FROM properties p LEFT JOIN facts f ON f.property_id = p.id',
    drafts: 'SELECT id, type, purpose, subject, body, status, approved_by, approved_at, sent_at FROM drafts',
    deal_dates: `SELECT d.name AS deal, d.side, d.status AS deal_status, x.label, x.date, x.time, x.counting_rule, x.days, x.direction, x.trigger_event AS counts_from, x.contract_page, x.clause, x.confirmed_at, x.done_at FROM deadlines x JOIN deals d ON d.id = x.deal_id WHERE x.state = 'open'`,
    deal_parties: 'SELECT d.name AS deal, p.role, p.name, p.page, p.confirmed_at FROM deal_parties p JOIN deals d ON d.id = p.deal_id',
    buyer_needs: 'SELECT c.name AS contact, n.kind, n.need, n.stated_at FROM buyer_needs n JOIN contacts c ON c.id = n.contact_id',
    showings: `SELECT CASE WHEN s.property_id IS NULL THEN 'buyer' ELSE 'seller' END AS side, c.name AS contact, coalesce(nullif(s.address, ''), p.address) AS address, s.date, s.time, s.shown_by, s.status, s.liked, s.concerns, s.feedback, s.verdict FROM showings s LEFT JOIN contacts c ON c.id = s.contact_id LEFT JOIN properties p ON p.id = s.property_id`,
    offers: `SELECT CASE WHEN o.property_id IS NULL THEN 'buyer' ELSE 'seller' END AS side, c.name AS contact, coalesce(nullif(o.address, ''), p.address) AS address, o.label, o.date, o.answer_by, o.status, o.price, o.costs, o.terms, o.notes FROM offers o LEFT JOIN contacts c ON c.id = o.contact_id LEFT JOIN properties p ON p.id = o.property_id`,
    checklists: `SELECT l.kind, coalesce(d.name, p.address, c.name, o.address) AS about, i.text, i.done_at FROM checklist_items i JOIN checklists l ON l.id = i.checklist_id LEFT JOIN deals d ON d.id = l.deal_id LEFT JOIN properties p ON p.id = l.property_id LEFT JOIN contacts c ON c.id = l.contact_id LEFT JOIN offers o ON o.id = l.offer_id ORDER BY l.id, i.position`,
  };
  return Object.entries(tables).map(([name, sql]) => {
    const st = store.db.prepare(sql);
    writeFileSync(join(dir, `${name}.csv`), toCsv(st.all() as Record<string, unknown>[], st.columns().map(c => c.name!)), { mode: 0o600 });
    return `${name}.csv`;
  });
}
