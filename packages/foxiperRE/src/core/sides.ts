import { addDays } from './dates.ts';
import { unsigned, type Desk } from './desk.ts';
import { fairHousing } from './gate/fairhousing.ts';
import { checkFacts } from './gate/facts.ts';
import { digits } from './gate/text.ts';
import type { Model } from './model/adapter.ts';
import { FollowUpSchema, PointsSchema } from './model/schemas.ts';
import { SKILLS } from './model/skills.ts';
import { COSTS, offerMath, parseMoney, tidyMoney, type OfferMath } from './money.ts';
import type { Store } from './store.ts';
import { UserError, type DraftView } from './types.ts';

export type NeedKind = 'must' | 'nice' | 'budget' | 'commute' | 'timing';
export interface Need { id: number; kind: NeedKind; need: string; statedAt: string | null }
export type Verdict = '' | 'yes' | 'maybe' | 'no';
export interface Showing {
  id: number; contactId: number | null; propertyId: number | null; address: string; date: string | null; time: string; shownBy: string; status: 'planned' | 'done' | 'cancelled';
  liked: string; concerns: string; feedback: string; verdict: Verdict;
}
export type OfferStatus = 'draft' | 'open' | 'countered' | 'accepted' | 'declined' | 'withdrawn';
export const TERMS = ['earnest', 'option', 'financing', 'closing', 'conditions'] as const;
export type Term = (typeof TERMS)[number];
export interface Offer {
  id: number; contactId: number | null; propertyId: number | null; address: string; label: string; date: string | null; answerBy: string | null; status: OfferStatus;
  price: string; costs: Record<string, string>; terms: Partial<Record<Term, string>>; notes: string; math: OfferMath;
}
export interface Feedback { total: number; heard: number; verdicts: { yes: number; maybe: number; no: number }; liked: { text: string; where: string }[]; concerns: { text: string; where: string }[]; waiting: number }
export interface SellerPlan { meetDate: string | null; meetTime: string; place: string; answers: Record<string, string>; price: string; reasons: string; points: string }

const KINDS: NeedKind[] = ['must', 'nice', 'budget', 'commute', 'timing'], STATUSES: OfferStatus[] = ['draft', 'open', 'countered', 'accepted', 'declined', 'withdrawn'], WAITING = ['open', 'countered'];
const numbers = (t: string) => new Set((digits(t).match(/\d[\d,.]*\d|\d/g) ?? []).map(n => n.replace(/,/g, '')));

/** Both paths: what a buyer wants and saw, and what a seller hears back. Nothing here searches, estimates or suggests an area. */
export class Sides {
  constructor(private getStore: () => Store, private model: Model, private desk: Desk) {}
  private get s() { return this.getStore(); }

  // ---- buyer needs
  needs(contactId: number): Need[] {
    return this.s.all('SELECT * FROM buyer_needs WHERE contact_id = ? ORDER BY id', contactId).map(r => ({ id: r.id, kind: r.kind, need: r.need, statedAt: r.stated_at }));
  }
  addNeed(contactId: number, kind: NeedKind, need: string) {
    this.s.getContact(contactId);
    const t = need?.trim();
    if (!t) throw new UserError('Write what they asked for first.');
    if (!KINDS.includes(kind)) throw new UserError('That isn’t a kind of need I know.');
    this.s.guard(t);
    if (fairHousing(t).blocks.length) throw new UserError('Write what they need from the home, the budget or the drive, such as "under 20 minutes to work". I can’t keep a wish about who lives nearby, how safe an area is or how good its schools are.', 'fair_housing');
    this.s.insert('buyer_needs', { contact_id: contactId, kind, need: t, stated_at: this.s.today() });
  }
  deleteNeed(id: number) { this.s.run('DELETE FROM buyer_needs WHERE id = ?', id); }

  // ---- showings
  private showing(r: any): Showing {
    return { id: r.id, contactId: r.contact_id, propertyId: r.property_id, address: r.address || r.p_address || '', date: r.date, time: r.time, shownBy: r.shown_by, status: r.status ?? 'planned', liked: r.liked, concerns: r.concerns, feedback: r.feedback, verdict: r.verdict };
  }
  private showingRows(where: string, ...p: (string | number)[]) {
    return this.s.all(`SELECT s.*, p.address AS p_address FROM showings s LEFT JOIN properties p ON p.id = s.property_id WHERE ${where} ORDER BY s.date IS NULL, s.date DESC, s.time DESC, s.id DESC`, ...p).map(r => this.showing(r));
  }
  showings(of: { contactId: number } | { propertyId: number }): Showing[] {
    return 'contactId' in of ? this.showingRows('s.contact_id = ? AND s.property_id IS NULL', of.contactId) : this.showingRows('s.property_id = ?', of.propertyId);
  }
  saveShowing(a: { id?: number; contactId?: number | null; propertyId?: number | null } & Partial<Omit<Showing, 'id' | 'contactId' | 'propertyId'>>): number {
    this.s.guard(a.address, a.shownBy, a.liked, a.concerns, a.feedback);
    if (a.date !== undefined) this.s.day(a.date, 'The showing date');
    if (a.status && !['planned', 'done', 'cancelled'].includes(a.status)) throw new UserError('That isn’t a status I know.');
    if (a.verdict && !['yes', 'maybe', 'no'].includes(a.verdict)) throw new UserError('That isn’t an answer I know.');
    return this.s.tx(() => {
      let id = a.id;
      if (!id) {
        if (!a.contactId && !a.propertyId) throw new UserError('Choose who or which home this showing is for.');
        if (!a.propertyId && !a.address?.trim()) throw new UserError('Add the address first.');
        if (!a.date) throw new UserError('Pick a day for the showing.');
        id = this.s.insert('showings', { contact_id: a.contactId ?? null, property_id: a.propertyId ?? null, status: 'planned' });
      }
      const old = this.showingRows('s.id = ?', id)[0];
      if (!old) throw new UserError('That showing is gone.', 'not_found');
      if (a.status === 'done' && (a.date ?? old.date ?? '') > this.s.today()) throw new UserError('That showing hasn’t happened yet.');
      this.s.patch('showings', id, { ...a, date: a.date === '' ? null : a.date }, { address: 'address', date: 'date', time: 'time', shownBy: 'shown_by', status: 'status', liked: 'liked', concerns: 'concerns', feedback: 'feedback', verdict: 'verdict' });
      // Seeing a home together is being in touch, so she doesn't have to log it twice.
      if (a.status === 'done' && old.status !== 'done' && old.contactId && !old.propertyId) this.s.addInteraction({ contactId: old.contactId, side: 'buyer', kind: 'showing', happenedAt: old.date ?? undefined, rawNote: '', summary: `Toured ${a.address ?? old.address}.`, stated: [] });
      return id;
    });
  }
  deleteShowing(id: number) { this.s.run('DELETE FROM showings WHERE id = ?', id); }
  /** Counts and quotes only. The app repeats what was said and doesn't interpret it. */
  summary(list: Showing[]): Feedback {
    const done = list.filter(x => x.status === 'done'), quote = (k: 'liked' | 'concerns') => done.filter(x => x[k].trim()).map(x => ({ text: x[k].trim(), where: [x.address, x.date].filter(Boolean).join(', ') }));
    return {
      total: done.length, heard: done.filter(x => x.liked || x.concerns || x.feedback || x.verdict).length, waiting: list.filter(x => x.status === 'planned' && x.date && x.date < this.s.today()).length,
      verdicts: { yes: done.filter(x => x.verdict === 'yes').length, maybe: done.filter(x => x.verdict === 'maybe').length, no: done.filter(x => x.verdict === 'no').length }, liked: quote('liked'), concerns: quote('concerns'),
    };
  }

  // ---- offers
  private offer(r: any): Offer {
    const costs = JSON.parse(r.costs), side = r.property_id ? 'seller' as const : 'buyer' as const;
    return { id: r.id, contactId: r.contact_id, propertyId: r.property_id, address: r.address, label: r.label, date: r.date, answerBy: r.answer_by, status: r.status ?? 'draft', price: r.price, costs, terms: JSON.parse(r.terms), notes: r.notes, math: offerMath(side, r.price, costs) };
  }
  offers(of: { contactId: number } | { propertyId: number }): Offer[] {
    return ('contactId' in of ? this.s.all('SELECT * FROM offers WHERE contact_id = ? AND property_id IS NULL ORDER BY id DESC', of.contactId) : this.s.all('SELECT * FROM offers WHERE property_id = ? ORDER BY id', of.propertyId)).map(r => this.offer(r));
  }
  saveOffer(a: { id?: number; contactId?: number | null; propertyId?: number | null } & Partial<Pick<Offer, 'address' | 'label' | 'date' | 'answerBy' | 'status' | 'price' | 'costs' | 'terms' | 'notes'>>): number {
    this.s.guard(a.address, a.label, a.notes, ...Object.values(a.terms ?? {}));
    if (a.date) this.s.day(a.date, 'The offer date');
    if (a.answerBy) this.s.day(a.answerBy, 'The answer date');
    if (a.status && !STATUSES.includes(a.status)) throw new UserError('That isn’t a status I know.');
    return this.s.tx(() => {
      let id = a.id;
      if (!id) {
        if (!a.contactId && !a.propertyId) throw new UserError('Choose who or which home this offer is for.');
        if (a.propertyId ? !a.label?.trim() : !a.address?.trim()) throw new UserError(a.propertyId ? 'Give the offer a short name, such as the agent’s name.' : 'Add the address first.');
        id = this.s.insert('offers', { contact_id: a.contactId ?? null, property_id: a.propertyId ?? null, date: this.s.today(), status: a.propertyId ? 'open' : 'draft' });
      }
      const r = this.s.one('SELECT * FROM offers WHERE id = ?', id);
      if (!r) throw new UserError('That offer is gone.', 'not_found');
      const old = this.offer(r), rows = COSTS[old.propertyId ? 'seller' : 'buyer'];
      const costs = a.costs && Object.fromEntries(rows.flatMap(c => { const v = tidyMoney(a.costs![c.key] ?? old.costs[c.key] ?? '', c.percent); return v ? [[c.key, v]] : []; }));
      const terms = a.terms && Object.fromEntries(TERMS.flatMap(k => { const v = (a.terms![k] ?? old.terms[k] ?? '').trim(); return v ? [[k, v]] : []; }));
      this.s.patch('offers', id, { ...a, costs, terms, price: a.price === undefined ? undefined : tidyMoney(a.price), date: a.date === '' ? null : a.date, answerBy: a.answerBy === '' ? null : a.answerBy }, { address: 'address', label: 'label', date: 'date', answerBy: 'answer_by', status: 'status', price: 'price', costs: 'costs', terms: 'terms', notes: 'notes' });
      return id;
    });
  }
  deleteOffer(id: number) { this.s.run('DELETE FROM offers WHERE id = ?', id); }

  // ---- seller appointment
  plan(contactId: number): SellerPlan {
    const r = this.s.one('SELECT * FROM seller_plans WHERE contact_id = ?', contactId);
    return { meetDate: r?.meet_date ?? null, meetTime: r?.meet_time ?? '', place: r?.place ?? '', answers: r ? JSON.parse(r.answers) : {}, price: r?.price ?? '', reasons: r?.reasons ?? '', points: r?.points ?? '' };
  }
  savePlan(contactId: number, p: Partial<SellerPlan>) {
    this.s.getContact(contactId);
    this.s.guard(p.place, p.reasons, p.points, ...Object.values(p.answers ?? {}));
    if (p.meetDate) this.s.day(p.meetDate, 'The appointment date');
    const bad = [p.reasons, p.points].flatMap(t => (t ? fairHousing(t).blocks : []))[0];
    if (bad) throw new UserError(`"${bad.quote}": ${bad.message} ${bad.fix}`, 'fair_housing');
    this.s.tx(() => {
      const next = { ...this.plan(contactId), ...p, ...(p.price === undefined ? {} : { price: tidyMoney(p.price) }), answers: { ...this.plan(contactId).answers, ...p.answers } };
      this.s.run('INSERT OR IGNORE INTO seller_plans (contact_id) VALUES (?)', contactId);
      this.s.run('UPDATE seller_plans SET meet_date = ?, meet_time = ?, place = ?, answers = ?, price = ?, reasons = ?, points = ? WHERE contact_id = ?', next.meetDate || null, next.meetTime, next.place, JSON.stringify(next.answers), next.price, next.reasons, next.points, contactId);
    });
  }
  /** Rewords her own reasons. A line with a number, a feature or a claim she didn't give is dropped. */
  async pricePoints(contactId: number): Promise<{ dropped: number }> {
    const p = this.plan(contactId);
    if (!p.price || !p.reasons.trim()) throw new UserError('Enter the price you chose and your reasons first.');
    const r = await this.model.complete('price-points', { price: p.price, reasons: p.reasons }, PointsSchema), known = numbers(`${p.price} ${p.reasons}`);
    const mine = [{ id: 1, propertyId: 0, key: '', label: 'Reasons', value: `${p.reasons} ${p.price}`, source: 'other' as const, verified: true }];
    const good = r.points.map(x => x.trim()).filter(x => ![...numbers(x)].some(n => !known.has(n.replace(/\.$/, ''))) && !fairHousing(x).blocks.length && !checkFacts(x, mine, [], [], []).some(i => i.code === 'fact_missing')
      && !/\b(?:worth|valued? at|appreciat\w+|market (?:is|has|shows|trend)|comparable|comps?|will sell)\b/i.test(x.replace(new RegExp(p.reasons.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '')));
    if (!good.length) throw new UserError('The writing model added things you didn’t say, so I threw its answer away. Try again, or write the points yourself.', 'model_invalid');
    this.savePlan(contactId, { points: good.join('\n') });
    return { dropped: r.points.length - good.length };
  }

  // ---- weekly update
  homesOf(contactId: number) { return this.s.properties().filter(p => p.listing.sellerId === contactId); }
  /** Feedback since the last update that went out, or the past week. */
  async draftUpdate(propertyId: number, plain = false): Promise<DraftView> {
    const s = this.s, p = s.getProperty(propertyId), sellerId = p.listing.sellerId;
    if (!sellerId) throw new UserError('Choose whose home this is first.');
    const c = s.getContact(sellerId);
    if (c.doNotContact) throw new UserError(`${c.name} is marked do not contact.`, 'do_not_contact');
    const sent = s.drafts({ propertyId }).filter(d => d.contactId === sellerId && d.sentAt).map(d => d.sentAt!.slice(0, 10)).sort().at(-1), since = sent && sent < s.today() ? sent : addDays(s.today(), -7);
    const recent = this.showings({ propertyId }).filter(x => x.status === 'done' && x.date && x.date >= since && x.date <= s.today()), sum = this.summary(recent), first = c.name.split(' ')[0]!, home = p.address;
    if (!recent.length) throw new UserError('There’s no showing to report since the last update. Add what you heard after a showing first.');
    const list = (title: string, x: { text: string }[]) => (x.length ? `\n\n${title}\n${x.map(i => `- ${i.text}`).join('\n')}` : '');
    let r = { subject: `This week at ${home}`.slice(0, 60), body: `Hi ${first},\n\nWe had ${recent.length} ${recent.length === 1 ? 'showing' : 'showings'} since we last talked.${list('What people liked:', sum.liked)}${list('What gave them pause:', sum.concerns)}\n\nWant to talk any of this through?` };
    if (!plain) r = await this.model.complete('seller-update', {
      seller: { name: c.name }, home, showings: recent.length, feedback: recent.map(x => ({ date: x.date, liked: x.liked || undefined, concerns: x.concerns || undefined, other: x.feedback || undefined })),
      writing_samples: s.settings().writingSamples.slice(0, 2).map(x => x.slice(0, 700)),
    }, FollowUpSchema);
    return this.desk.view(s.addDraft({ type: 'follow_up_email', purpose: 'service', contactId: sellerId, propertyId, subject: r.subject.trim(), body: unsigned(r.body), skill: plain ? '' : 'seller-update', skillVersion: plain ? '' : SKILLS['seller-update'].version }));
  }

  // ---- what needs her
  /** Showings and offer answers with a day attached. */
  upcoming(until: string) {
    const s = this.s, today = s.today();
    const showings = this.s.all(`SELECT s.*, p.address AS p_address, c.name AS c_name, l.seller_id FROM showings s LEFT JOIN properties p ON p.id = s.property_id LEFT JOIN contacts c ON c.id = s.contact_id LEFT JOIN listings l ON l.property_id = s.property_id
      WHERE s.status = 'planned' AND s.date IS NOT NULL AND s.date <= ? ORDER BY s.date, s.time`, until).map(r => ({
        kind: 'showing' as const, id: r.id as number, contactId: (r.property_id ? r.seller_id : r.contact_id) as number | null, date: r.date as string, time: r.time as string,
        label: r.date < today ? `How did the showing go? ${r.address || r.p_address}` : `Showing, ${r.address || r.p_address}`, who: (r.property_id ? r.shown_by : r.c_name) as string | null,
      }));
    const offers = this.s.all(`SELECT o.*, p.address AS p_address, c.name AS c_name, l.seller_id FROM offers o LEFT JOIN properties p ON p.id = o.property_id LEFT JOIN contacts c ON c.id = o.contact_id LEFT JOIN listings l ON l.property_id = o.property_id
      WHERE o.status IN ('${WAITING.join("','")}') AND o.answer_by IS NOT NULL AND o.answer_by <= ? ORDER BY o.answer_by`, until).map(r => ({
        kind: 'offer' as const, id: r.id as number, contactId: (r.property_id ? r.seller_id : r.contact_id) as number | null, date: r.answer_by as string, time: '', label: `Offer needs an answer, ${r.address || r.p_address}`, who: (r.property_id ? r.label : r.c_name) as string | null,
      }));
    const meetings = s.all(`SELECT m.*, c.name FROM seller_plans m JOIN contacts c ON c.id = m.contact_id WHERE m.meet_date IS NOT NULL AND m.meet_date >= ? AND m.meet_date <= ?`, today, until).map(r => ({
      kind: 'meeting' as const, id: r.contact_id as number, contactId: r.contact_id as number | null, date: r.meet_date as string, time: r.meet_time as string, label: 'Listing appointment', who: r.name as string | null,
    }));
    return [...showings, ...offers, ...meetings].sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  }
  /** Lights the room: a showing or appointment today, a showing that needs notes, or an offer to answer by tomorrow. */
  waiting(): number {
    const today = this.s.today();
    return this.upcoming(addDays(today, 1)).filter(x => x.kind === 'offer' || x.date <= today).length;
  }
}
