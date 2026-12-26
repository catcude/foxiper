import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';
import { listBackups, manualBackup, restore } from '../../src/core/backup.ts';
import { MIGRATIONS } from '../../src/core/db.ts';
import { Store } from '../../src/core/store.ts';

/** A database exactly as the installed app (release 1) left it, with made-up records in every table that existed. */
function releaseOne(file: string) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(MIGRATIONS[0]!); db.exec(MIGRATIONS[1]!); db.exec('PRAGMA user_version = 2');
  db.exec(`
    INSERT INTO contacts (id, name, role, email, opted_out, address, created_at) VALUES (1, 'Elena Garcia', 'buyer', 'elena@example.com', 0, '1 Sample St', '2025-12-01'), (2, 'June Park', 'seller', '', 1, '', '2025-12-01');
    INSERT INTO permissions VALUES (1, 'email', 'yes', '2025-12-01', 'Sign-in sheet');
    INSERT INTO interactions (contact_id, kind, happened_at, raw_note) VALUES (1, 'call', '2025-12-20', 'Liked the yard');
    INSERT INTO properties VALUES (5, '412 Maple St', 'Round Rock', '78664', '2025-12-01');
    INSERT INTO listings (id, property_id, status, agreement_end) VALUES (1, 5, 'active', '2026-03-01');
    INSERT INTO facts (property_id, key, label, value, source, verified) VALUES (5, 'bedrooms', 'Bedrooms', '3', 'seller', 1);
    INSERT INTO deals (id, property_id, contact_id, side, created_at) VALUES (7, 5, 2, 'seller', '2025-12-10');
    INSERT INTO deadlines (id, deal_id, label, date, contract_page, clause, confirmed_at) VALUES (3, 7, 'Closing', '2026-01-30', 9, 'Closing on or before', '2025-12-11');
    INSERT INTO tasks (title, due, kind, contact_id, deal_id, created_at) VALUES ('Send the survey', '2026-01-08', 'promise', 1, 7, '2025-12-10');
    INSERT INTO buyer_needs (contact_id, need, stated_at) VALUES (1, 'Three bedrooms', '2025-12-05');
    INSERT INTO showings (contact_id, property_id, date, feedback) VALUES (1, 5, '2025-12-15', 'Nice light');
    INSERT INTO offers (contact_id, property_id, date, status, notes) VALUES (1, 5, '2025-12-16', 'open', 'Verbal');
    INSERT INTO groups VALUES (1, 'Renters', 90, '2025-12-01'); INSERT INTO group_members VALUES (1, 1);
    INSERT INTO drafts (type, body, contact_id, status, created_at, updated_at) VALUES ('follow_up_email', 'Hi Elena', 1, 'draft', '2025-12-20', '2025-12-20');
    INSERT INTO settings VALUES ('brokerName', '"Sample Oak Realty LLC"');
  `);
  return db;
}
const TABLES = ['contacts', 'permissions', 'interactions', 'properties', 'listings', 'facts', 'deals', 'deadlines', 'tasks', 'buyer_needs', 'showings', 'offers', 'groups', 'group_members', 'drafts', 'settings'];

test('her release 1 records come through the upgrade unchanged', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'fre-up-')), 'desk.db'), db = releaseOne(file);
  const before = Object.fromEntries(TABLES.map(t => [t, db.prepare(`SELECT * FROM ${t}`).all()]));
  db.close();
  const s = new Store(file, () => new Date(2026, 0, 5, 10));
  expect(s.one('PRAGMA user_version')).toEqual({ user_version: MIGRATIONS.length });
  for (const t of TABLES) { const now = s.all(`SELECT * FROM ${t}`); expect(now, t).toHaveLength(before[t]!.length); now.forEach((r, i) => expect(r, t).toMatchObject(before[t]![i] as object)); }
  expect(s.one('PRAGMA integrity_check')).toEqual({ integrity_check: 'ok' }); expect(s.all('PRAGMA foreign_key_check')).toEqual([]);
  expect(s.contacts().map(c => c.name)).toEqual(['Elena Garcia', 'June Park']); expect(s.getProperty(5).listing).toMatchObject({ status: 'active', sellerId: null });
  s.close(); const again = new Store(file); expect(again.contacts()).toHaveLength(2); again.close();                     // opening twice upgrades once
});
test('the two migrations already on her Mac are never edited', () => {
  expect(MIGRATIONS.slice(0, 2).map(m => createHash('sha256').update(m).digest('hex').slice(0, 16))).toEqual(['129192707bf822eb', '9469fab86a725a92']);
});
test('a backup made before the update can still be restored after it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fre-up-')), backups = join(dir, 'backups'), old = join(dir, 'old.db');
  const live = new Store(join(dir, 'desk.db'), () => new Date(2026, 0, 5, 10)); await manualBackup(live, backups);
  releaseOne(old).close();
  const name = listBackups(backups)[0]!.name; (await import('node:fs')).copyFileSync(old, join(backups, name));
  const back = await restore(live, backups, name);
  expect(back.contacts()).toHaveLength(2); expect(back.one('PRAGMA user_version')).toEqual({ user_version: MIGRATIONS.length }); back.close();
});
