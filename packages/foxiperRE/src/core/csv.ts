import { type Contact, type Role, UserError } from './types.ts';

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (quoted) throw new UserError('This file has an unclosed quote, so I can’t tell where the rows end.');
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}

/** A leading = + - @ makes spreadsheets run a cell as a formula, so those get a quote mark in front. */
export function toCsv(rows: Record<string, unknown>[], columns = Object.keys(rows[0] ?? {})): string {
  const cell = (v: unknown) => {
    let s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (/^[=@\t\r]/.test(s) || /^[+-](?![\d(). -]*$)/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns, ...rows.map(r => columns.map(c => r[c]))].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

type Field = 'name' | 'first' | 'last' | 'phone' | 'email' | 'address' | 'role' | 'source';
const HEADERS: [Field, RegExp][] = [
  ['first', /^first ?name$|^first$/], ['last', /^last ?name$|^last$|^surname$/], ['name', /^(full |contact |client )?name$/],
  ['email', /e-?mail/], ['phone', /phone|mobile|cell/], ['role', /^(role|type|client type|contact type)$/], ['source', /source/],
  ['address', /^(?:mailing |home |street |property )?address(?: 1)?$/],
];
const NEVER = /birth|dob|\bage\b|ssn|social security|race|ethnic|religio|national|marital|spouse|child|kids|health|disab|gender|\bsex\b|bank|account|loan/;

/** Apple Contacts exports vCards. Name, phone, email and address are read; birthdays, relatives and notes never are. */
export function vcardRows(text: string): string[][] {
  const un = (s: string) => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
  const rows = text.replace(/\r?\n[ \t]/g, '').split(/BEGIN:VCARD/i).slice(1).map(card => {
    const get = (k: string) => { const m = new RegExp(`^(?:item\\d+\\.)?${k}(?:;[^:\\r\\n]*)?:(.*)$`, 'im').exec(card); return m ? m[1]! : ''; };
    const [box = '', unit = '', street = '', city = '', state = '', zip = ''] = get('ADR').split(/(?<!\\);/).map(un);
    return [un(get('FN')), un(get('TEL')).replace(/^tel:/, ''), un(get('EMAIL')), [box, street, unit, city, `${state} ${zip}`.trim()].filter(Boolean).join(', '), 'Contacts app'];
  });
  return [['Name', 'Phone', 'Email', 'Address', 'Source'], ...rows];
}

export interface ImportRow { line: number; name: string; phone: string; email: string; address: string; role: Role; source: string; duplicateOf: string | null; problem: string | null }
export interface ImportPreview { rows: ImportRow[]; used: string[]; ignored: string[]; refused: string[] }

export function previewImport(text: string, existing: Contact[]): ImportPreview {
  const [head, ...body] = /^\uFEFF?\s*BEGIN:VCARD/i.test(text) ? vcardRows(text) : parseCsv(text);
  if (!head || !body.length) throw new UserError('This file has no rows to import.');
  const map = new Map<Field, number>(), used: string[] = [], ignored: string[] = [], refused: string[] = [];
  head.forEach((h, i) => {
    const key = h.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/^e mail$/, 'email');
    if (NEVER.test(key)) { refused.push(h.trim()); return; }
    const f = HEADERS.find(([name, re]) => re.test(key) && !map.has(name));
    if (f) { map.set(f[0], i); used.push(h.trim()); } else if (h.trim()) ignored.push(h.trim());
  });
  if (!map.has('name') && !map.has('first')) throw new UserError('I need a column called Name, or First Name and Last Name.');
  const tidy = (s: string) => s.replace(/\D/g, '').slice(-10);
  const seen = existing.map(c => ({ name: c.name.toLowerCase(), phone: tidy(c.phone), email: c.email.toLowerCase(), label: c.name }));
  const rows = body.map((r, i): ImportRow => {
    const get = (f: Field) => (map.has(f) ? r[map.get(f)!] ?? '' : '').trim();
    const name = get('name') || [get('first'), get('last')].filter(Boolean).join(' ');
    const phone = get('phone'), email = get('email'), t = get('role').toLowerCase();
    const role: Role = /both/.test(t) || (/buy/.test(t) && /sell/.test(t)) ? 'both' : /buy/.test(t) ? 'buyer' : /sell/.test(t) ? 'seller' : 'other';
    const dup = seen.find(s => (s.email && s.email === email.toLowerCase()) || (s.phone.length >= 10 && s.phone === tidy(phone)) || (name && s.name === name.toLowerCase()));
    seen.push({ name: name.toLowerCase(), phone: tidy(phone), email: email.toLowerCase(), label: `${name} (row ${i + 2})` });
    return { line: i + 2, name, phone, email, address: get('address'), role, source: get('source') || 'CSV import', duplicateOf: name && dup ? dup.label : null, problem: name ? null : 'No name' };
  });
  return { rows, used, ignored, refused };
}
