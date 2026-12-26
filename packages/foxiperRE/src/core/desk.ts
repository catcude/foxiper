import { addDays, resolvePhrase } from './dates.ts';
import { Deals } from './deals.ts';
import { evaluateDraft, fullText, needsReview, reviewHash, signature } from './gate/evaluate.ts';
import { checkRemarks } from './gate/remarks.ts';
import { removeSensitive, scanSensitive } from './gate/sensitive.ts';
import { NO } from './gate/facts.ts';
import { normal } from './gate/text.ts';
import type { Model } from './model/adapter.ts';
import { CopySchema, FollowUpSchema, NoteSchema, ReviewSchema } from './model/schemas.ts';
import { SKILLS } from './model/skills.ts';
import { Lists } from './lists.ts';
import { Sides } from './sides.ts';
import type { Store } from './store.ts';
import { UserError, type AdType, type Contact, type Draft, type DraftView, type NameMatch, type Proposal, type ProposedTask, type Purpose, type Side } from './types.ts';

const first = (name: string) => name.trim().split(/\s+/)[0]!.toLowerCase();
const last = (name: string) => name.trim().split(/\s+/).at(-1)!.toLowerCase();

/** Everything the window and Foxiper can ask for that takes more than one read or write. */
export class Desk {
  readonly lists: Lists; readonly deals: Deals; readonly sides: Sides;
  constructor(private getStore: () => Store, private model: Model) {
    this.lists = new Lists(getStore); this.deals = new Deals(getStore, model, this.lists); this.sides = new Sides(getStore, model, this);
  }
  get store() { return this.getStore(); }

  /** Contract dates she has confirmed, showings and offer answers, soonest first. */
  dates(ahead = 14) {
    const until = addDays(this.store.today(), ahead);
    return [
      ...this.deals.upcoming(until).map(d => ({ kind: 'deadline' as const, id: d.id, date: d.date, time: d.time, label: d.label, who: d.deal as string | null, open: { screen: 'deals' as const, record: d.dealId as number | null }, changing: d.changing })),
      ...this.sides.upcoming(until).map(x => ({ kind: x.kind, id: x.id, date: x.date, time: x.time, label: x.label, who: x.who, open: { screen: 'sides' as const, record: x.contactId }, changing: false })),
    ].sort((a, b) => a.date.localeCompare(b.date));
  }
  /** One for each deal with something to check, and one for each contract date due by the day after tomorrow. */
  dealsWaiting() { return this.deals.list().filter(d => d.waiting).length + this.deals.upcoming(addDays(this.store.today(), 2)).length; }

  // ---- names
  /** Everyone a written name could mean. "The Garcias" matches every Garcia; the app never picks for her. */
  matches(name: string): NameMatch[] {
    const q = normal(name).replace(/^the /, '').replace(/^(?:mr|mrs|ms|dr)\.? /, '');
    if (q.length < 2) return [];
    const forms = new Set([q, q.replace(/(?<=ch|sh|s|x|z)es$/, ''), q.replace(/s$/, '')]);
    const all = this.store.contacts();
    const exact = all.filter(c => forms.has(normal(c.name)));
    const loose = all.filter(c => forms.has(last(c.name)) || forms.has(first(c.name)) || normal(c.name).startsWith(`${q} `) || (q.includes(' ') && normal(c.name).includes(q)));
    return (q.includes(' ') && exact.length ? exact : [...new Set([...exact, ...loose])]).map(c => this.hint(c));
  }
  private hint(c: Contact): NameMatch {
    return { id: c.id, name: c.name, role: c.role, hint: [c.phone.slice(-4) && `phone ending ${c.phone.slice(-4)}`, c.email, c.lastContact ? `last contact ${c.lastContact}` : 'no conversations yet'].filter(Boolean).slice(0, 2).join(', ') };
  }

  // ---- note box
  /** Works out what a note means and proposes records. Saves nothing to her contacts or tasks. */
  async propose(note: string, contactId: number | null = null): Promise<Proposal> {
    const clean = removeSensitive(note.trim());
    if (!clean.text) throw new UserError(clean.removed.length ? `That note only had ${clean.removed.join(' and ')}, which I don’t keep.` : 'Write a few words first.');
    if (clean.text.length > 6000) throw new UserError('That note is very long. Split it in two.');
    const today = this.store.today(), at = this.store.now();
    const base: Proposal = {
      id: null, note: clean.text, personName: null, matches: [], contactId, side: null, kind: 'note', summary: '', stated: [], tasks: [], followUp: null,
      removed: clean.removed, usedModel: false, notice: null, createdAt: at,
    };
    let r;
    try { r = await this.model.complete('note-to-tasks', { note: clean.text }, NoteSchema); }
    catch (e) {
      if (!(e instanceof UserError)) throw e;
      // Without the model the note still goes somewhere: match a name by plain text and let her fill in the rest.
      const named = this.store.contacts().filter(c => new RegExp(`\\b${last(c.name).replace(/[^\p{L}\p{N}]/gu, '.')}(?:s|es)?\\b`, 'iu').test(clean.text));
      return this.withPerson({ ...base, matches: named.map(c => this.hint(c)), notice: `${e.message} You can still fill this in yourself.` }, contactId);
    }
    const inNote = (s: string) => normal(clean.text).includes(normal(s));
    const okay = (s: string) => !scanSensitive(s).length;
    const tasks: ProposedTask[] = r.tasks.filter(t => okay(t.title)).map(t => {
      const phrase = t.when && inNote(t.when) ? t.when : null;            // a date she didn't write is a date the model made up
      const title = t.title.replace(/^remind (?:me|her|us) to /i, '');
      return { title: title.charAt(0).toUpperCase() + title.slice(1), duePhrase: phrase, due: phrase ? resolvePhrase(phrase, today) : null, kind: t.kind };
    });
    const personName = r.person_name && inNote(r.person_name) ? r.person_name.trim() : null;
    return this.withPerson({
      ...base, usedModel: true, personName, matches: personName ? this.matches(personName) : [], side: r.side, kind: r.kind,
      summary: okay(r.summary) ? r.summary : removeSensitive(r.summary).text, stated: r.stated.filter(s => s.trim() && okay(s)), tasks,
      followUp: r.follow_up && okay(r.follow_up.goal) ? r.follow_up : null,
    }, contactId);
  }
  private withPerson(p: Proposal, contactId: number | null): Proposal {
    if (contactId) { const c = this.store.getContact(contactId); return { ...p, contactId, personName: p.personName ?? c.name, matches: [this.hint(c)], side: p.side ?? sideOf(c) }; }
    const only = p.matches.length === 1 ? p.matches[0]! : null;
    return only ? { ...p, contactId: only.id, side: p.side ?? sideOf(this.store.getContact(only.id)) } : p;
  }

  /** Her confirmation. This is the only path from a note to saved records. */
  accept(p: Proposal, choice: { contactId: number | null; newContactName?: string | null }): { contactId: number | null; tasks: number } {
    const s = this.store;
    return s.tx(() => {
      let contactId = choice.contactId;
      if (!contactId && choice.newContactName?.trim()) contactId = s.addContact({ name: choice.newContactName, role: p.side ?? 'other', source: 'Note' }).id;
      const c = contactId ? s.getContact(contactId) : null;
      if (c && p.side && c.role !== 'both' && c.role !== p.side) s.updateContact(c.id, { role: c.role === 'other' ? p.side : 'both' });
      if (c) s.addInteraction({ contactId: c.id, side: p.side, kind: p.kind, rawNote: p.note, summary: p.summary, stated: p.stated });
      for (const t of p.tasks) s.addTask({ title: t.title, due: t.due, kind: t.kind, contactId, side: p.side });
      const next = p.tasks[0];
      if (c && next) s.updateContact(c.id, { nextStep: next.title, nextStepDue: next.due });
      if (!c && !p.tasks.length) throw new UserError('Choose who this is about, or keep at least one task.');
      if (p.id) s.deleteProposal(p.id);
      return { contactId, tasks: p.tasks.length };
    });
  }

  // ---- drafts
  view(d: Draft): DraftView {
    const s = this.store, contact = d.contactId ? s.getContact(d.contactId) : null, property = d.propertyId ? s.getProperty(d.propertyId) : null, settings = s.settings();
    const history = contact ? this.history(contact).map(i => `${i.date} ${i.note} ${i.summary}`).concat(s.tasks('t.contact_id = ?', contact.id).map(t => `${t.title} ${t.due ?? ''}`)).concat(property ? this.heard(property.id) : []).join('\n') : undefined;
    const recipients = d.groupId ? s.recipients(d.groupId).to.length : null;
    return {
      ...d, groupName: d.groupId ? s.getGroup(d.groupId).name : null, recipients, check: evaluateDraft(d, { settings, today: s.today(), contact, property, history, recipients: recipients ?? undefined }), signature: signature(d.type, settings, property),
      contactName: contact?.name ?? null, address: property?.address ?? null,
    };
  }
  /** What a weekly update may count or quote. */
  private heard(propertyId: number): string[] {
    const list = this.sides.showings({ propertyId }).filter(x => x.status === 'done');
    return [...list.map((x, i) => `${i + 1} ${x.date} ${x.liked} ${x.concerns} ${x.feedback}`), this.store.getProperty(propertyId).address];
  }
  private history(c: Contact) { return this.store.interactions(c.id).slice(0, 6).map(i => ({ date: i.happenedAt, side: i.side, note: i.rawNote.slice(0, 900), summary: i.summary })); }

  async draftFollowUp(contactId: number, goal: string, opts: { channel?: 'text' | 'email' | 'letter'; purpose?: Purpose; side?: Side | null } = {}): Promise<DraftView> {
    const s = this.store, c = s.getContact(contactId), channel = opts.channel ?? 'email';
    if (c.doNotContact) throw new UserError(`${c.name} is marked do not contact.`, 'do_not_contact');
    const purpose = opts.purpose ?? 'marketing';
    if (c.optedOut && purpose === 'marketing') throw new UserError(`${c.name} opted out of marketing.`, 'opted_out');
    s.guard(goal);
    const r = await this.model.complete('follow-up', {
      channel, goal: goal.slice(0, 400), today: s.today(), client: { name: c.name, side: opts.side ?? sideOf(c) },
      conversations: this.history(c).filter(i => !opts.side || !i.side || i.side === opts.side),
      open_tasks: s.tasks('t.done_at IS NULL AND t.contact_id = ?', c.id).slice(0, 6).map(t => ({ title: t.title, due: t.due })),
      writing_samples: s.settings().writingSamples.slice(0, 2).map(x => x.slice(0, 700)),
    }, FollowUpSchema);
    return this.view(s.addDraft({
      type: channel === 'text' ? 'follow_up_text' : channel === 'letter' ? 'letter' : 'follow_up_email', purpose, contactId, propertyId: null, subject: channel === 'email' ? r.subject.trim() : '', body: unsigned(r.body),
      skill: 'follow-up', skillVersion: SKILLS['follow-up'].version,
    }));
  }

  /** One email for a whole group. She reads it, approves it and sends it from her own email. */
  async draftGroup(groupId: number, topic: string): Promise<DraftView> {
    const s = this.store, g = s.getGroup(groupId);
    s.guard(topic);
    const r = await this.model.complete('group-email', {
      topic: topic.slice(0, 300), audience: g.name, month: new Date(`${s.today()}T12:00`).toLocaleDateString('en-US', { month: 'long' }),
      writing_samples: s.settings().writingSamples.slice(0, 2).map(x => x.slice(0, 700)),
    }, FollowUpSchema);
    const d = s.addDraft({ type: 'group_email', purpose: 'marketing', contactId: null, propertyId: null, groupId, subject: r.subject.trim(), body: unsigned(r.body), skill: 'group-email', skillVersion: SKILLS['group-email'].version });
    return this.review(d.id).catch(() => this.view(s.getDraft(d.id)));
  }

  async draftListing(propertyId: number, formats: AdType[]): Promise<DraftView[]> {
    const p = this.store.getProperty(propertyId), facts = p.facts.filter(f => f.verified && !NO.test(f.value.trim()));   // "Pool: No" is worth recording, not advertising
    if (!formats.length) throw new UserError('Pick at least one format.');
    if (facts.length < 3) throw new UserError('Mark at least three facts as verified first. I only write from those.');
    const keptOut = (t: string) => { const r = checkRemarks(t); return r.blocks.length + r.warnings.length > 0; };   // a lockbox fact is hers to note, not the MLS description's
    const out: DraftView[] = [];
    for (const format of new Set(formats)) {
      const r = await this.model.complete('listing-copy', {
        format, address: p.address, city: p.city, status: p.listing.status, facts: facts.filter(f => format !== 'mls' || !keptOut(`${f.label}: ${f.value}`)).map(f => ({ id: f.id, fact: f.label, value: f.value })),
        max_characters: format === 'mls' ? this.store.settings().mlsLimit ?? 1024 : undefined,
      }, CopySchema);
      const lines = r.sentences.map(x => ({ sentence: x.text.trim(), factIds: x.fact_ids.filter(id => facts.some(f => f.id === id)) }));
      const d = this.store.addDraft({
        type: format, purpose: 'marketing', contactId: null, propertyId, subject: format === 'buyer_email' ? r.subject.trim() : '',
        body: lines.map(l => l.sentence).join(format === 'flyer' ? '\n' : ' '), citations: lines, skill: 'listing-copy', skillVersion: SKILLS['listing-copy'].version,
      });
      out.push(await this.review(d.id).catch(() => this.view(this.store.getDraft(d.id))));   // no review yet still leaves her a draft, just not an approvable one
    }
    return out;
  }

  /** Asks the model for wording concerns. Its verdict is kept per version, so asking again can't shop for a better answer. */
  async review(id: number): Promise<DraftView> {
    const d = this.store.getDraft(id), hash = reviewHash(d);
    if (!needsReview(d.type) || d.review?.hash === hash) return this.view(d);
    const r = await this.model.complete('fair-housing-review', { subject: d.subject || undefined, text: d.body }, ReviewSchema);
    const status = await this.model.status();
    // She may have kept typing while the model read; a review of old words says nothing about the new ones.
    if (reviewHash(this.store.getDraft(id)) === hash) {
      const text = `${d.subject}\n${d.body}`;
      this.store.setReview(id, { hash, concerns: r.concerns.filter(c => c.quote.trim() && text.includes(c.quote.trim())), at: this.store.now(), model: status.model ?? '' });
    }
    return this.view(this.store.getDraft(id));
  }

  approve(id: number, seen: string): DraftView {
    const d = this.store.getDraft(id), v = this.view(d);
    if (seen !== d.body) throw new UserError('This draft changed since you last saw it. Read it again first.', 'stale');
    if (v.check.blocks.length) throw new UserError(`Not ready to approve: ${v.check.blocks[0]!.message}`, 'blocked');
    const s = this.store.settings();
    this.store.approve(id, s.licensedName || s.agentName || 'Owner', reviewHash(d));
    return this.view(this.store.getDraft(id));
  }

  /** The only way approved words leave the app. Checks everything again, because permission may have changed since. */
  release(id: number): { text: string; subject: string; to: string; bcc: string[] } {
    const d = this.store.getDraft(id), v = this.view(d);
    if (d.status !== 'approved' || d.approvedHash !== reviewHash(d)) throw new UserError('Approve this draft before you copy it.', 'not_approved');
    if (v.check.blocks.length) {
      this.store.unapprove(id);
      throw new UserError(`Something changed since you approved this: ${v.check.blocks[0]!.message}`, 'blocked');
    }
    this.store.markUsed(id);
    return { text: fullText(d, v.signature), subject: d.subject, to: d.contactId ? this.store.getContact(d.contactId).email : '', bcc: d.groupId ? this.store.recipients(d.groupId).to.map(r => r.email) : [] };
  }

  /** She says it went out, so the history writes itself. The app can't see her outbox, and it doesn't guess. */
  markSent(id: number): DraftView {
    const s = this.store, d = s.getDraft(id);
    if (d.status !== 'approved' || !d.usedAt || !(d.contactId || d.groupId)) throw new UserError('Copy or open the message first, then tell me it went out.');
    if (!d.sentAt) s.tx(() => {
      const kind = d.type === 'follow_up_text' ? 'text' as const : d.type === 'letter' ? 'letter' as const : 'email' as const;
      const keep = (t: string) => (scanSensitive(t).length ? '' : t);   // history follows the storage rules even when a message didn't
      const what = keep(d.subject) ? `Sent "${d.subject}"` : kind === 'letter' ? 'Sent a letter' : kind === 'text' ? 'Sent a text' : 'Sent an email';
      const log = (contactId: number, toGroup: boolean) => s.addInteraction({ contactId, side: null, kind, rawNote: toGroup ? '' : keep(d.body), summary: what, stated: [], toGroup });
      if (d.contactId) log(d.contactId, false); else for (const r of s.recipients(d.groupId!).to) log(r.id, true);
      s.markSent(id);
    });
    return this.view(s.getDraft(id));
  }
}

/** The app signs messages itself, so a goodbye the model added would make two. */
export const unsigned = (body: string) => body.trim().replace(/\n+(?:take care|best|best regards|warm regards|warmly|regards|sincerely|cheers|thanks|thank you|talk soon|stay warm|yours)[,.!]?[ \t]*(?:\n[^\n]{0,60}){0,3}$/i, '').trim();

const sideOf = (c: Contact): Side | null => (c.role === 'buyer' || c.role === 'seller' ? c.role : null);
