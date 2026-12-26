import { DatabaseSync } from 'node:sqlite';

/** Append only. Each entry runs once, in order; `user_version` records how far a database has got. */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE contacts (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'other', phone TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '', buyer_stage TEXT NOT NULL DEFAULT '',
    seller_stage TEXT NOT NULL DEFAULT '', next_step TEXT NOT NULL DEFAULT '', next_step_due TEXT, last_contact TEXT,
    opted_out INTEGER NOT NULL DEFAULT 0, do_not_contact INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
  );
  CREATE TABLE permissions (
    contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE, channel TEXT NOT NULL,
    status TEXT NOT NULL, obtained_at TEXT, source TEXT, PRIMARY KEY (contact_id, channel)
  );
  CREATE TABLE permission_log (
    id INTEGER PRIMARY KEY, contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE, what TEXT NOT NULL,
    value TEXT NOT NULL, obtained_at TEXT, source TEXT, at TEXT NOT NULL
  );
  CREATE TABLE interactions (
    id INTEGER PRIMARY KEY, contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE, side TEXT,
    kind TEXT NOT NULL, happened_at TEXT NOT NULL, raw_note TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '',
    stated TEXT NOT NULL DEFAULT '[]'
  );
  CREATE TABLE properties (
    id INTEGER PRIMARY KEY, address TEXT NOT NULL, city TEXT NOT NULL DEFAULT '', zip TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
  );
  CREATE TABLE facts (
    id INTEGER PRIMARY KEY, property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE, key TEXT NOT NULL,
    label TEXT NOT NULL, value TEXT NOT NULL, source TEXT NOT NULL, verified INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE listings (
    id INTEGER PRIMARY KEY, property_id INTEGER NOT NULL UNIQUE REFERENCES properties(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'prep', other_broker TEXT NOT NULL DEFAULT '', other_broker_permission INTEGER NOT NULL DEFAULT 0,
    agreement_end TEXT, closing_date TEXT
  );
  CREATE TABLE deals (
    id INTEGER PRIMARY KEY, property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
    contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL, side TEXT, status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL
  );
  CREATE TABLE deadlines (
    id INTEGER PRIMARY KEY, deal_id INTEGER NOT NULL REFERENCES deals(id) ON DELETE CASCADE, label TEXT NOT NULL, trigger_event TEXT,
    date TEXT, contract_page INTEGER, clause TEXT, counting_rule TEXT, confirmed_at TEXT
  );
  CREATE TABLE tasks (
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, due TEXT, kind TEXT NOT NULL DEFAULT 'todo',
    contact_id INTEGER REFERENCES contacts(id) ON DELETE CASCADE, property_id INTEGER REFERENCES properties(id) ON DELETE CASCADE,
    deal_id INTEGER REFERENCES deals(id) ON DELETE CASCADE, side TEXT, done_at TEXT, created_at TEXT NOT NULL
  );
  CREATE TABLE drafts (
    id INTEGER PRIMARY KEY, type TEXT NOT NULL, purpose TEXT NOT NULL DEFAULT 'marketing',
    contact_id INTEGER REFERENCES contacts(id) ON DELETE CASCADE, property_id INTEGER REFERENCES properties(id) ON DELETE CASCADE,
    subject TEXT NOT NULL DEFAULT '', body TEXT NOT NULL, citations TEXT NOT NULL DEFAULT '[]', confirmed TEXT NOT NULL DEFAULT '[]',
    review TEXT, skill TEXT NOT NULL DEFAULT '', skill_version TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft',
    approved_by TEXT, approved_at TEXT, approved_hash TEXT, used_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE proposals (id INTEGER PRIMARY KEY, data TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE buyer_needs (
    id INTEGER PRIMARY KEY, contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE, need TEXT NOT NULL, stated_at TEXT
  );
  CREATE TABLE showings (
    id INTEGER PRIMARY KEY, contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
    property_id INTEGER REFERENCES properties(id) ON DELETE CASCADE, date TEXT, feedback TEXT NOT NULL DEFAULT '', status TEXT, notes TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE offers (
    id INTEGER PRIMARY KEY, contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
    property_id INTEGER REFERENCES properties(id) ON DELETE CASCADE, date TEXT, status TEXT, notes TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX interactions_contact ON interactions(contact_id, happened_at);
  CREATE INDEX tasks_open ON tasks(done_at, due);
  CREATE INDEX facts_property ON facts(property_id);
  `,
  `
  CREATE TABLE groups (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, every_days INTEGER, created_at TEXT NOT NULL);
  CREATE TABLE group_members (
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE, contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    PRIMARY KEY (group_id, contact_id)
  );
  CREATE INDEX group_members_contact ON group_members(contact_id);
  ALTER TABLE contacts ADD COLUMN address TEXT NOT NULL DEFAULT '';
  ALTER TABLE drafts ADD COLUMN group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE;
  ALTER TABLE drafts ADD COLUMN sent_at TEXT;
  ALTER TABLE interactions ADD COLUMN to_group INTEGER NOT NULL DEFAULT 0;
  `,
  `
  ALTER TABLE deals ADD COLUMN name TEXT NOT NULL DEFAULT '';
  ALTER TABLE deals ADD COLUMN skip_days TEXT NOT NULL DEFAULT '[]';
  CREATE TABLE deal_documents (
    id INTEGER PRIMARY KEY, deal_id INTEGER NOT NULL REFERENCES deals(id) ON DELETE CASCADE, kind TEXT NOT NULL, file_name TEXT NOT NULL,
    text_hash TEXT NOT NULL, pages INTEGER NOT NULL, unreadable TEXT NOT NULL DEFAULT '[]', weekend TEXT NOT NULL DEFAULT '[]', notice TEXT NOT NULL DEFAULT '', added_at TEXT NOT NULL
  );
  CREATE TABLE deal_parties (
    id INTEGER PRIMARY KEY, deal_id INTEGER NOT NULL REFERENCES deals(id) ON DELETE CASCADE, role TEXT NOT NULL, name TEXT NOT NULL,
    page INTEGER, clause TEXT, confirmed_at TEXT
  );
  ALTER TABLE deadlines ADD COLUMN document_id INTEGER REFERENCES deal_documents(id) ON DELETE SET NULL;
  ALTER TABLE deadlines ADD COLUMN role TEXT NOT NULL DEFAULT 'deadline';
  ALTER TABLE deadlines ADD COLUMN state TEXT NOT NULL DEFAULT 'open';
  ALTER TABLE deadlines ADD COLUMN trigger_id INTEGER REFERENCES deadlines(id) ON DELETE SET NULL;
  ALTER TABLE deadlines ADD COLUMN days INTEGER;
  ALTER TABLE deadlines ADD COLUMN direction TEXT NOT NULL DEFAULT 'after';
  ALTER TABLE deadlines ADD COLUMN move_weekend INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE deadlines ADD COLUMN time TEXT NOT NULL DEFAULT '';
  ALTER TABLE deadlines ADD COLUMN words TEXT NOT NULL DEFAULT '';
  ALTER TABLE deadlines ADD COLUMN caution TEXT NOT NULL DEFAULT '';
  ALTER TABLE deadlines ADD COLUMN replaces_id INTEGER REFERENCES deadlines(id) ON DELETE SET NULL;
  ALTER TABLE deadlines ADD COLUMN pending_date TEXT;
  ALTER TABLE deadlines ADD COLUMN done_at TEXT;
  ALTER TABLE listings ADD COLUMN seller_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL;
  ALTER TABLE buyer_needs ADD COLUMN kind TEXT NOT NULL DEFAULT 'must';
  ALTER TABLE showings ADD COLUMN address TEXT NOT NULL DEFAULT '';
  ALTER TABLE showings ADD COLUMN time TEXT NOT NULL DEFAULT '';
  ALTER TABLE showings ADD COLUMN shown_by TEXT NOT NULL DEFAULT '';
  ALTER TABLE showings ADD COLUMN liked TEXT NOT NULL DEFAULT '';
  ALTER TABLE showings ADD COLUMN concerns TEXT NOT NULL DEFAULT '';
  ALTER TABLE showings ADD COLUMN verdict TEXT NOT NULL DEFAULT '';
  ALTER TABLE offers ADD COLUMN address TEXT NOT NULL DEFAULT '';
  ALTER TABLE offers ADD COLUMN label TEXT NOT NULL DEFAULT '';
  ALTER TABLE offers ADD COLUMN answer_by TEXT;
  ALTER TABLE offers ADD COLUMN price TEXT NOT NULL DEFAULT '';
  ALTER TABLE offers ADD COLUMN costs TEXT NOT NULL DEFAULT '{}';
  ALTER TABLE offers ADD COLUMN terms TEXT NOT NULL DEFAULT '{}';
  CREATE TABLE seller_plans (
    contact_id INTEGER PRIMARY KEY REFERENCES contacts(id) ON DELETE CASCADE, meet_date TEXT, meet_time TEXT NOT NULL DEFAULT '', place TEXT NOT NULL DEFAULT '',
    answers TEXT NOT NULL DEFAULT '{}', price TEXT NOT NULL DEFAULT '', reasons TEXT NOT NULL DEFAULT '', points TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE checklists (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, deal_id INTEGER REFERENCES deals(id) ON DELETE CASCADE, property_id INTEGER REFERENCES properties(id) ON DELETE CASCADE,
    contact_id INTEGER REFERENCES contacts(id) ON DELETE CASCADE, offer_id INTEGER REFERENCES offers(id) ON DELETE CASCADE, created_at TEXT NOT NULL
  );
  CREATE TABLE checklist_items (
    id INTEGER PRIMARY KEY, checklist_id INTEGER NOT NULL REFERENCES checklists(id) ON DELETE CASCADE, text TEXT NOT NULL, position INTEGER NOT NULL, done_at TEXT
  );
  CREATE TABLE checklist_starts (kind TEXT PRIMARY KEY, items TEXT, reviewed_at TEXT);
  CREATE INDEX deadlines_deal ON deadlines(deal_id, state);
  CREATE INDEX checklist_items_list ON checklist_items(checklist_id, position);
  `,
];

export function openDb(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  const { user_version: from } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  if (from > MIGRATIONS.length) {
    db.close();
    throw new Error('This data was saved by a newer version of the app. Update the app, then open it again.');
  }
  for (let v = from; v < MIGRATIONS.length; v++) {
    transaction(db, () => { db.exec(MIGRATIONS[v]!); db.exec(`PRAGMA user_version = ${v + 1}`); });
  }
  return db;
}

export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  if (db.isTransaction) return fn();
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}
