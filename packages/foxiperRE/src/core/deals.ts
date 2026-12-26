import { cleanPage, findAddress, findParties, findPassages, pageProblem, tidyName, weekendClauses, type Passage } from './contract.ts';
import { countDays, isDay, isWeekend, weekday, type Counting } from './dates.ts';
import { removeSensitive, scanSensitive } from './gate/sensitive.ts';
import { digits, hashText, normal } from './gate/text.ts';
import type { Lists } from './lists.ts';
import type { Model } from './model/adapter.ts';
import { PartiesSchema, PassageSchema } from './model/schemas.ts';
import type { Store } from './store.ts';
import { UserError, type Side } from './types.ts';

export type DocKind = 'contract' | 'amendment';
export type DealStatus = 'open' | 'closed' | 'ended';
export interface DealDocument { id: number; kind: DocKind; fileName: string; pages: number; unreadable: { page: number; why: string; checked: boolean }[]; weekend: { page: number; clause: string }[]; notice: string; addedAt: string }
export interface Party { id: number; role: 'buyer' | 'seller'; name: string; page: number | null; clause: string | null; confirmed: boolean }
/** `mention` is a date the app found and nobody has called a deadline. It is kept in view, not hidden. */
export type DeadlineState = 'open' | 'mention' | 'dropped' | 'replaced';
export interface Deadline {
  id: number; dealId: number; documentId: number | null; role: 'deadline' | 'event'; state: DeadlineState; label: string;
  rule: Counting; date: string | null; time: string; days: number | null; direction: 'after' | 'before'; moveWeekend: boolean;
  triggerId: number | null; trigger: string; page: number | null; clause: string | null; words: string; caution: string;
  confirmedAt: string | null; doneAt: string | null; replacesId: number | null;
  /** What the date would become because something it counts from changed. The confirmed date stands until she agrees. */
  pendingDate: string | null;
  weekend: string | null;
}
export interface Deal { id: number; name: string; side: Side | null; contactId: number | null; contactName: string | null; status: DealStatus; skipDays: string[]; createdAt: string }
export interface DealDetail { deal: Deal; documents: DealDocument[]; parties: Party[]; deadlines: Deadline[]; mentions: Deadline[]; replaced: Deadline[]; dropped: Deadline[] }
export interface DeadlineInput {
  label: string; role?: 'deadline' | 'event'; rule: Counting; date?: string | null; time?: string; days?: number | null; direction?: 'after' | 'before'; moveWeekend?: boolean;
  triggerId?: number | null; trigger?: string; replacesId?: number | null;
}
const BATCH = 8, STATUS: DealStatus[] = ['open', 'closed', 'ended'];

export class Deals {
  constructor(private getStore: () => Store, private model: Model, private lists: Lists) {}
  private get s() { return this.getStore(); }

  // ---- reading
  private deal(r: any): Deal {
    return { id: r.id, name: r.name || 'Deal', side: r.side, contactId: r.contact_id, contactName: r.contact_name ?? null, status: r.status, skipDays: JSON.parse(r.skip_days), createdAt: r.created_at };
  }
  getDeal(id: number): Deal {
    const r = this.s.one('SELECT d.*, c.name AS contact_name FROM deals d LEFT JOIN contacts c ON c.id = d.contact_id WHERE d.id = ?', id);
    if (!r) throw new UserError('That deal is gone.', 'not_found');
    return this.deal(r);
  }
  private row(r: any): Deadline {
    const date: string | null = r.pending_date ?? r.date;
    return {
      id: r.id, dealId: r.deal_id, documentId: r.document_id, role: r.role, state: r.state, label: r.label, rule: r.counting_rule ?? 'fixed', date: r.date, time: r.time, days: r.days, direction: r.direction, moveWeekend: !!r.move_weekend,
      triggerId: r.trigger_id, trigger: r.trigger_event ?? '', page: r.contract_page, clause: r.clause, words: r.words, caution: r.caution, confirmedAt: r.confirmed_at, doneAt: r.done_at, replacesId: r.replaces_id, pendingDate: r.pending_date,
      weekend: date && isWeekend(date) ? weekday(date) : null,
    };
  }
  private rows(dealId: number): Deadline[] { return this.s.all('SELECT * FROM deadlines WHERE deal_id = ? ORDER BY date IS NULL, date, id', dealId).map(r => this.row(r)); }
  private one(id: number): Deadline {
    const r = this.s.one('SELECT * FROM deadlines WHERE id = ?', id);
    if (!r) throw new UserError('That date is gone.', 'not_found');
    return this.row(r);
  }
  private documents(dealId: number): DealDocument[] {
    return this.s.all('SELECT * FROM deal_documents WHERE deal_id = ? ORDER BY id', dealId).map(r => ({ id: r.id, kind: r.kind, fileName: r.file_name, pages: r.pages, unreadable: JSON.parse(r.unreadable), weekend: JSON.parse(r.weekend), notice: r.notice, addedAt: r.added_at }));
  }
  private parties(dealId: number): Party[] {
    return this.s.all('SELECT * FROM deal_parties WHERE deal_id = ? ORDER BY role DESC, id', dealId).map(r => ({ id: r.id, role: r.role, name: r.name, page: r.page, clause: r.clause, confirmed: !!r.confirmed_at }));
  }
  get(id: number): DealDetail {
    const all = this.rows(id), of = (s: DeadlineState) => all.filter(d => d.state === s);
    return { deal: this.getDeal(id), documents: this.documents(id), parties: this.parties(id), deadlines: of('open'), mentions: of('mention').sort((a, b) => (a.page ?? 0) - (b.page ?? 0) || a.id - b.id), replaced: of('replaced'), dropped: of('dropped') };
  }
  /** How many things on this deal are waiting for her. */
  waiting(d: DealDetail): number {
    if (d.deal.status !== 'open') return 0;
    return d.deadlines.filter(x => !x.confirmedAt || x.pendingDate).length + d.documents.flatMap(x => x.unreadable).filter(u => !u.checked).length + +d.parties.some(p => !p.confirmed);
  }
  list() {
    return this.s.all(`SELECT id FROM deals ORDER BY status = 'open' DESC, id DESC`).map(r => {
      const d = this.get(r.id), next = d.deadlines.find(x => x.confirmedAt && !x.doneAt && x.role === 'deadline' && x.date);
      return { ...d.deal, waiting: this.waiting(d), next: next ? { label: next.label, date: next.date! } : null };
    });
  }
  /** Confirmed dates only. This is the one way a contract date reaches Today. */
  upcoming(until: string) {
    return this.s.all(`SELECT x.id, x.deal_id, x.label, x.date, x.time, x.pending_date, d.name, (SELECT count(*) FROM deadlines n WHERE n.replaces_id = x.id AND n.state = 'open' AND n.confirmed_at IS NULL) AS changing
      FROM deadlines x JOIN deals d ON d.id = x.deal_id WHERE d.status = 'open' AND x.state = 'open' AND x.role = 'deadline' AND x.confirmed_at IS NOT NULL AND x.done_at IS NULL AND x.date <= ? ORDER BY x.date, x.id`, until)
      .map(r => ({ id: r.id as number, dealId: r.deal_id as number, label: r.label as string, date: r.date as string, time: r.time as string, deal: (r.name || 'Deal') as string, changing: !!(r.pending_date || r.changing) }));
  }

  // ---- the deal itself
  create(p: { name: string; side: Side | null; contactId?: number | null }): number {
    const name = p.name?.trim();
    if (!name) throw new UserError('Add the property’s address first.');
    if (p.side !== 'buyer' && p.side !== 'seller') throw new UserError('Pick which side you’re on.');
    this.s.guard(name);
    return this.s.insert('deals', { name, side: p.side, contact_id: p.contactId ?? null, created_at: this.s.now() });
  }
  update(id: number, p: { name?: string; side?: Side; contactId?: number | null; status?: DealStatus; skipDays?: string[] }) {
    this.getDeal(id);
    if (p.name !== undefined && !p.name.trim()) throw new UserError('A deal needs a name.');
    if (p.status && !STATUS.includes(p.status)) throw new UserError('That isn’t a status I know.');
    if (p.skipDays?.some(d => !isDay(d))) throw new UserError('One of those isn’t a real date.');
    this.s.guard(p.name);
    this.s.tx(() => {
      this.s.patch('deals', id, { ...p, skipDays: p.skipDays && [...new Set(p.skipDays)].sort() }, { name: 'name', side: 'side', contactId: 'contact_id', status: 'status', skipDays: 'skip_days' });
      if (p.skipDays) this.recount(id);
    });
  }
  remove(id: number) { this.s.run('DELETE FROM deals WHERE id = ?', id); }

  // ---- reading a contract
  /** `pages` is the text of each page, read in the window. Only names, dates and the clauses around them are kept. */
  async addDocument(a: { dealId: number | null; name?: string; side?: Side | null; contactId?: number | null; kind: DocKind; fileName: string; pages: string[] }): Promise<{ dealId: number; found: number; mentions: number }> {
    if (!Array.isArray(a.pages) || !a.pages.length || a.pages.length > 150 || a.pages.some(p => typeof p !== 'string' || p.length > 60_000)) throw new UserError('I couldn’t read that file.');
    if (a.kind === 'amendment' && !a.dealId) throw new UserError('Open the deal this amendment belongs to, then add it there.');
    if (!a.dealId && a.side !== 'buyer' && a.side !== 'seller') throw new UserError('Pick which side you’re on.');
    const hash = hashText(...a.pages);
    if (a.dealId && this.s.one('SELECT id FROM deal_documents WHERE deal_id = ? AND text_hash = ?', a.dealId, hash)) throw new UserError('That file is already on this deal.');
    const unreadable = a.pages.flatMap((p, i) => { const why = pageProblem(p); return why ? [{ page: i + 1, why, checked: false }] : []; });
    const pages = a.pages.map(cleanPage), passages = findPassages(pages), notes: string[] = [];

    const sorted = new Map<Passage, { type: 'deadline' | 'event' | 'neither'; label: string }>();
    const ask = passages.filter(p => !p.known);
    try {
      for (let i = 0; i < ask.length; i += BATCH) {
        const part = ask.slice(i, i + BATCH);
        const r = await this.model.complete('contract-dates', { document: a.kind, passages: part.map((p, id) => ({ id: id + 1, text: `${p.clause.slice(0, p.at)}«${p.words}»${p.clause.slice(p.at + p.words.length)}` })) }, PassageSchema);
        for (const x of r.items) { const p = part[x.id - 1]; if (p && !sorted.has(p)) sorted.set(p, { type: x.type, label: this.label(x.label, p) }); }
      }
    } catch (e) {
      if (!(e instanceof UserError)) throw e;
      notes.push(`${e.message} So I sorted ${sorted.size ? 'only some of the dates' : 'none of the dates'}. Every date I found is still listed, for you to pick from.`);
    }
    let parties = a.kind === 'contract' ? findParties(pages) : [], address = findAddress(pages);
    if (a.kind === 'contract' && (parties.length < 2 || !address) && !notes.length) {
      try {
        const first = pages.slice(0, 2), r = await this.model.complete('contract-parties', { text: first.join('\n').slice(0, 9000) }, PartiesSchema);
        const on = (t: string) => first.findIndex(p => t.trim().length > 2 && normal(p).includes(normal(t)));
        for (const role of ['seller', 'buyer'] as const) {
          const n = on(r[role]), name = tidyName(r[role]);
          if (n < 0 || !name || parties.some(p => p.role === role)) continue;
          const i = normal(first[n]!).indexOf(normal(r[role]));
          parties = [...parties, { role, name, page: n + 1, clause: first[n]!.slice(Math.max(0, i - 80), i + r[role].length + 80).trim() }];
        }
        if (!address && on(r.address) >= 0 && /\d/.test(r.address)) address = tidyName(r.address);
      } catch (e) { if (!(e instanceof UserError)) throw e; }
    }

    return this.s.tx(() => {
      const dealId = a.dealId ?? this.create({ name: a.name?.trim() || address || `Contract added ${this.s.today()}`, side: a.side ?? null, contactId: a.contactId });
      const before = this.rows(dealId).filter(d => d.state === 'open');
      const doc = this.s.insert('deal_documents', { deal_id: dealId, kind: a.kind, file_name: removeSensitive(a.fileName).text.slice(0, 160), text_hash: hash, pages: pages.length, unreadable: JSON.stringify(unreadable), weekend: JSON.stringify(weekendClauses(pages)), notice: notes.join(' '), added_at: this.s.now() });
      if (!this.parties(dealId).length) for (const p of parties) this.s.insert('deal_parties', { deal_id: dealId, role: p.role, name: p.name, page: p.page, clause: p.clause.slice(0, 600) });
      let found = 0, effective = this.triggerRow(before, 'effective'), closing = this.triggerRow(before, 'closing');
      const put = (p: Passage, label: string, role: 'deadline' | 'event', state: DeadlineState) => this.s.insert('deadlines', {
        deal_id: dealId, document_id: doc, label, role, state, trigger_event: p.trigger || null, date: p.date, contract_page: p.page, clause: p.clause, counting_rule: p.rule, days: p.days, direction: p.direction, time: p.time, words: p.words, caution: p.caution,
      });
      const amended = a.kind === 'amendment', made: { id: number; p: Passage }[] = [];
      for (const known of ['effective', 'closing'] as const) {
        const all = passages.filter(p => p.known === known), best = all.find(p => p.date) ?? all[0];
        for (const p of all) {
          // The same date said twice isn't a second question. A different one is.
          if (p !== best && (!p.date || p.date === best!.date)) { put(p, '', 'event', 'mention'); continue; }
          const id = put(p, known === 'closing' ? 'Closing' : amended ? 'Amendment signed' : 'Effective date', known === 'closing' ? 'deadline' : 'event', 'open');
          found++; made.push({ id, p });
          if (p === best && !amended) { if (known === 'effective') effective ??= id; else closing ??= id; }
        }
      }
      if (!amended && !effective && passages.some(p => /effective date/i.test(p.trigger))) {
        effective = this.s.insert('deadlines', { deal_id: dealId, document_id: doc, label: 'Effective date', role: 'event', state: 'open', counting_rule: 'fixed', caution: 'I couldn’t find this date in the contract. Other dates count from it, so look for it yourself, often near the signatures.' });
        found++;
      }
      for (const p of ask) {
        const s = sorted.get(p), open = !!s && s.type !== 'neither' && !!s.label;
        const id = put(p, open ? s.label : '', s?.type === 'event' ? 'event' : 'deadline', open ? 'open' : 'mention');
        if (open) { found++; made.push({ id, p }); }
        const t = p.rule === 'fixed' ? null : /effective date/i.test(p.trigger) ? effective : /\bclos(?:ing|e|es)\b/i.test(p.trigger) ? closing : null;
        if (t) this.s.run('UPDATE deadlines SET trigger_id = ? WHERE id = ?', t, id);
      }
      if (amended) for (const { id, p } of made) {
        const old = this.suggest(this.one(id), p, before);
        if (old) this.s.run('UPDATE deadlines SET replaces_id = ? WHERE id = ?', old, id);
      }
      this.recount(dealId);
      return { dealId, found, mentions: this.rows(dealId).filter(d => d.documentId === doc && d.state === 'mention').length };
    });
  }
  /** A label is the only thing the model writes. It can't carry a number the clause doesn't have, or anything private. */
  private label(raw: string, p: Passage): string {
    const l = raw.replace(/[«»"]/g, '').replace(/\s+/g, ' ').trim().replace(/\.$/, '');
    const has = new Set(digits(p.clause).match(/\d+/g) ?? []);
    if (!l || l.length > 80 || scanSensitive(l).length || (digits(l).match(/\d+/g) ?? []).some(n => !has.has(n))) return '';
    return l[0]!.toUpperCase() + l.slice(1);
  }
  private triggerRow(rows: Deadline[], which: 'effective' | 'closing'): number | null {
    return rows.find(d => (which === 'effective' ? /^effective date$/i : /^closing$/i).test(d.label))?.id ?? null;
  }
  /** A guess at which earlier date an amendment changes. She sees both and can choose another. */
  private suggest(n: Deadline, p: Passage, before: Deadline[]): number | null {
    if (n.label === 'Amendment signed') return null;
    const same = before.find(d => normal(d.label) === normal(n.label));
    if (same) return same.id;
    const words = (t: string) => new Set(normal(t).split(/[^a-z]+/).filter(w => w.length > 4 && !/^(?:within|after|before|buyer|seller|contract|notice|effective|deliver|paragraph|changed)$/.test(w)));
    const mine = words(`${n.label} ${p.clause}`);
    const best = before.filter(d => d.role === 'deadline').map(d => { const w = words(d.label); return { d, n: [...w].filter(x => mine.has(x)).length / Math.max(1, w.size) }; }).sort((a, b) => b.n - a.n)[0];
    return best && best.n >= 0.6 ? best.d.id : null;
  }
  markPageRead(documentId: number, page: number, checked: boolean) {
    const r = this.s.one('SELECT unreadable FROM deal_documents WHERE id = ?', documentId);
    if (!r) return;
    this.s.run('UPDATE deal_documents SET unreadable = ? WHERE id = ?', JSON.stringify((JSON.parse(r.unreadable) as DealDocument['unreadable']).map(u => (u.page === page ? { ...u, checked } : u))), documentId);
  }
  saveParties(dealId: number, list: { id?: number; role: 'buyer' | 'seller'; name: string }[]) {
    this.getDeal(dealId);
    this.s.guard(...list.map(p => p.name));
    this.s.tx(() => {
      const keep = list.filter(p => p.name.trim()), old = this.parties(dealId);
      for (const o of old) if (!keep.some(p => p.id === o.id)) this.s.run('DELETE FROM deal_parties WHERE id = ?', o.id);
      for (const p of keep) {
        if (p.id && old.some(o => o.id === p.id)) this.s.run('UPDATE deal_parties SET name = ?, role = ?, confirmed_at = ? WHERE id = ?', p.name.trim(), p.role, this.s.now(), p.id);
        else this.s.insert('deal_parties', { deal_id: dealId, role: p.role, name: p.name.trim(), confirmed_at: this.s.now() });
      }
    });
  }

  // ---- dates
  private work(d: Pick<Deadline, 'rule' | 'date' | 'days' | 'direction' | 'moveWeekend'>, triggerDate: string | null, skip: string[]): string | null {
    if (d.rule === 'fixed') return d.date;
    return triggerDate && d.days !== null ? countDays(triggerDate, d.days, { direction: d.direction, rule: d.rule, moveWeekend: d.moveWeekend, skip }) : null;
  }
  /** Works out a date without saving anything, so she can see it before she agrees to it. */
  preview(dealId: number, i: DeadlineInput): { date: string | null; weekend: string | null; waitingFor: string | null } {
    const t = i.triggerId ? this.one(i.triggerId) : null;
    if (t && t.dealId !== dealId) throw new UserError('Those two dates are on different deals.');
    const input = this.check(i), date = this.work(input, t?.date ?? null, this.getDeal(dealId).skipDays);
    return { date, weekend: date && isWeekend(date) ? weekday(date) : null, waitingFor: input.rule !== 'fixed' && t && !t.confirmedAt ? t.label : null };
  }
  private check(i: DeadlineInput) {
    if (!['fixed', 'calendar', 'business'].includes(i.rule)) throw new UserError('Pick how the days are counted.');
    if (i.date && !isDay(i.date)) throw new UserError('That isn’t a real date.');
    if (i.rule !== 'fixed' && i.days != null && !(Number.isInteger(i.days) && i.days >= 0 && i.days <= 999)) throw new UserError('Enter the number of days, from 0 to 999.');
    if (i.rule !== 'fixed' && i.direction !== undefined && i.direction !== 'after' && i.direction !== 'before') throw new UserError('Pick before or after.');
    return { rule: i.rule, date: i.date || null, days: i.rule === 'fixed' ? null : i.days ?? null, direction: i.direction ?? 'after' as const, moveWeekend: i.rule !== 'fixed' && !!i.moveWeekend };
  }
  /**
   * Her yes to one date: what it's called, what it counts from, how it's counted and the day it lands on.
   * `seen` is the day on her screen. If the app now works out another one, nothing is confirmed.
   */
  confirm(dealId: number, id: number | null, i: DeadlineInput, seen: string | null): number {
    const label = i.label?.trim();
    if (!label) throw new UserError('Give this date a name first.');
    this.s.guard(label, i.trigger);
    const old = id ? this.one(id) : null, deal = this.getDeal(dealId), input = this.check(i), t = i.triggerId ? this.one(i.triggerId) : null;
    if ((old && old.dealId !== dealId) || (t && t.dealId !== dealId)) throw new UserError('Those two dates are on different deals.');
    if (input.rule !== 'fixed') {
      if (input.days === null) throw new UserError('Enter the number of days. I won’t guess it.');
      if (!t) throw new UserError('Pick the date this counts from.');
      if (!t.confirmedAt || !t.date) throw new UserError(`Confirm "${t.label}" first. This date counts from it.`);
      for (let x: Deadline | null = t, n = 0; x; x = x.triggerId ? this.one(x.triggerId) : null) if (x.id === id || n++ > 50) throw new UserError('Two dates can’t count from each other.');
    }
    const date = this.work(input, t?.date ?? null, deal.skipDays);
    if (!date) throw new UserError('Pick a date first. I won’t guess it.');
    if (seen !== date) throw new UserError('This date changed since you last saw it. Check it again.', 'stale');
    return this.s.tx(() => {
      const row = {
        label, role: i.role ?? old?.role ?? 'deadline', state: 'open', counting_rule: input.rule, date, time: (i.time ?? old?.time ?? '').trim(), days: input.days, direction: input.direction, move_weekend: +input.moveWeekend,
        trigger_id: input.rule === 'fixed' ? null : t!.id, trigger_event: input.rule === 'fixed' ? null : t!.label, confirmed_at: this.s.now(), pending_date: null,
      };
      const saved = old ? old.id : this.s.insert('deadlines', { deal_id: dealId, ...row });
      if (old) this.s.run(`UPDATE deadlines SET ${Object.keys(row).map(k => `${k} = ?`).join(', ')} WHERE id = ?`, ...Object.values(row), old.id);
      if (old && old.date !== date) this.s.run('UPDATE deadlines SET done_at = NULL WHERE id = ?', saved);
      const replaces = i.replacesId !== undefined ? i.replacesId : old?.replacesId ?? null;
      if (replaces) {
        const gone = this.one(replaces);
        if (gone.dealId !== dealId || gone.id === saved) throw new UserError('Pick a date on this deal to replace.');
        this.s.run(`UPDATE deadlines SET state = 'replaced', pending_date = NULL WHERE id = ?`, gone.id);
        this.s.run('UPDATE deadlines SET trigger_id = ? WHERE trigger_id = ? AND id <> ?', saved, gone.id, saved);
        this.s.run('UPDATE deadlines SET role = ? WHERE id = ?', gone.role, saved);
      }
      this.s.run('UPDATE deadlines SET replaces_id = ? WHERE id = ?', replaces, saved);
      this.recount(dealId);
      return saved;
    });
  }
  /** Agrees to a date that moved because something it counts from moved. */
  acceptMove(id: number, seen: string) {
    const d = this.one(id);
    if (!d.pendingDate || d.pendingDate !== seen) throw new UserError('This date changed since you last saw it. Check it again.', 'stale');
    this.s.tx(() => { this.s.run('UPDATE deadlines SET date = pending_date, pending_date = NULL, confirmed_at = ?, done_at = NULL WHERE id = ?', this.s.now(), id); this.recount(d.dealId); });
  }
  /** A confirmed date never moves by itself. It gets a new date waiting beside it. */
  private recount(dealId: number) {
    const skip = this.getDeal(dealId).skipDays;
    for (let pass = 0, moved = true; moved && pass < 10; pass++) {
      moved = false;
      const rows = this.rows(dealId), by = new Map(rows.map(r => [r.id, r]));
      for (const d of rows) {
        if (d.rule === 'fixed' || !['open', 'mention'].includes(d.state)) continue;
        const t = d.triggerId ? by.get(d.triggerId) : undefined, now = this.work(d, t?.date ?? null, skip);
        if (d.confirmedAt) {
          const next = now && t?.confirmedAt && now !== d.date ? now : null;
          if (next !== d.pendingDate) { this.s.run('UPDATE deadlines SET pending_date = ? WHERE id = ?', next, d.id); moved = true; }
        } else if (now !== d.date) { this.s.run('UPDATE deadlines SET date = ? WHERE id = ?', now, d.id); moved = true; }
      }
    }
  }
  /** `mention` puts a passage back among the ones to choose from; `open` asks her to confirm it. */
  setState(id: number, state: 'open' | 'mention' | 'dropped') {
    const d = this.one(id);
    if (!['open', 'mention', 'dropped'].includes(state) || d.state === 'replaced') throw new UserError('That date was already replaced.');
    const n = this.rows(d.dealId).filter(x => x.triggerId === id && x.state === 'open' && x.confirmedAt).length;
    if (state !== 'open' && n) throw new UserError(`${n} confirmed ${n === 1 ? 'date counts' : 'dates count'} from this. Change ${n === 1 ? 'it' : 'them'} first.`);
    if (state !== 'open' && !d.clause) this.s.run('DELETE FROM deadlines WHERE id = ?', id);         // typed by hand: there is no clause to go back to
    else this.s.run('UPDATE deadlines SET state = ?, confirmed_at = NULL, pending_date = NULL, done_at = NULL WHERE id = ?', state, id);
    this.s.tx(() => this.recount(d.dealId));
  }
  setDone(id: number, done: boolean) {
    if (done && !this.one(id).confirmedAt) throw new UserError('Confirm this date first.');
    this.s.run('UPDATE deadlines SET done_at = ? WHERE id = ?', done ? this.s.now() : null, id);
  }
  checklist(dealId: number) {
    const { side } = this.getDeal(dealId);
    return this.lists.find(side === 'seller' ? 'contract_seller' : 'contract_buyer', { dealId });
  }
}
