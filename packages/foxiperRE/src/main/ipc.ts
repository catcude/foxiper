import { addDays } from '../core/dates.ts';
import { previewImport } from '../core/csv.ts';
import type { BackupInfo } from '../core/backup.ts';
import type { Desk } from '../core/desk.ts';
import type { DeadlineInput, DealStatus, DocKind } from '../core/deals.ts';
import { type ListKind, type ListOwner } from '../core/lists.ts';
import { COSTS } from '../core/money.ts';
import type { NeedKind, SellerPlan, Sides } from '../core/sides.ts';
import type { Model } from '../core/model/adapter.ts';
import { LEAD_QUESTIONS, seasonIdeas } from '../core/model/skills.ts';
import { todayView } from '../core/today.ts';
import { UserError, type AdType, type Channel, type Contact, type Draft, type Fact, type Interaction, type Listing, type PermissionStatus, type Proposal, type Purpose, type Settings, type Side, type TaskKind, type Touch } from '../core/types.ts';

export interface WindowHost {
  desk: Desk; model: Model;
  copy(text: string): void;
  email(to: string, subject: string, body: string, bcc?: string[]): Promise<void>;
  listBackups(): BackupInfo[];
  backup(): Promise<string>;
  restore(name: string): Promise<void>;
  exportCsv(): Promise<string | null>;
  showDataFolder(): void;
  protection(): Promise<'on' | 'off' | null>;
  sample: (() => void) | null;
}

/** What the window can do. This list and the six tools in http.ts are the app's whole surface. */
export function windowApi(h: WindowHost) {
  const { desk, model } = h, s = () => desk.store, { deals, sides, lists } = desk;
  return {
    home: () => {
      const t = todayView(s()), views = s().drafts()
        // An approved message stays here until she says it went out, so she can still copy it.
        .filter(d => d.status === 'draft' || ((d.contactId || d.groupId) && !d.sentAt && d.updatedAt.slice(0, 10) >= addDays(t.today, -7))).map(d => desk.view(d));
      const st = s().settings();
      return {
        ...t, dates: desk.dates(), settings: st, proposals: s().proposals(), drafts: views, hasPeople: s().contacts().length > 0, hasListings: s().properties().length > 0, canLoadSample: !!h.sample,
        // The house lights a room only for these.
        waiting: {
          today: s().proposals().length + t.due.filter(x => x.due && x.due <= t.today).length,
          people: t.queue.filter(q => q.kind !== 'quiet' && q.due && q.due <= t.today).length + views.filter(v => (v.contactId || v.groupId) && v.status === 'draft').length,
          listings: views.filter(v => v.propertyId && !v.contactId).length, deals: desk.dealsWaiting(), sides: sides.waiting(),
          settings: [st.brokerConfirmedAt, st.licensedName || st.teamName].filter(x => !x).length,
        },
      };
    },
    firstOpenToday: () => { const first = s().settings().lastOpenedDay !== s().today(); if (first) s().setting('lastOpenedDay', s().today()); return first; },

    propose: (a: { note: string; contactId?: number | null }) => desk.propose(a.note, a.contactId ?? null),
    accept: (a: { proposal: Proposal; contactId: number | null; newContactName?: string | null }) => desk.accept(a.proposal, a),
    dismissProposal: (a: { id: number }) => s().deleteProposal(a.id),

    contacts: () => s().contacts(),
    contact: (a: { id: number }) => ({
      contact: s().getContact(a.id), interactions: s().interactions(a.id), tasks: s().tasks('t.contact_id = ? AND t.done_at IS NULL', a.id),
      drafts: s().drafts({ contactId: a.id }).map(d => desk.view(d)), log: s().permissionLog(a.id), groups: s().groups(), inGroups: s().groupsOf(a.id), questions: LEAD_QUESTIONS,
    }),
    addContact: (a: Partial<Contact> & { name: string }) => s().addContact(a),
    updateContact: (a: { id: number; patch: Partial<Contact> }) => s().updateContact(a.id, a.patch),
    deleteContact: (a: { id: number }) => s().deleteContact(a.id),
    setPermission: (a: { id: number; channel: Channel; status: PermissionStatus; obtainedAt: string | null; source: string | null }) => s().setPermission(a.id, a.channel, a.status, a.obtainedAt, a.source),
    setLimits: (a: { id: number; optedOut?: boolean; doNotContact?: boolean }) => s().setContactLimits(a.id, { optedOut: a.optedOut, doNotContact: a.doNotContact }),
    addInteraction: (a: Omit<Interaction, 'id' | 'happenedAt' | 'toGroup'>) => s().addInteraction(a),
    previewImport: (a: { text: string }) => previewImport(a.text, s().contacts()),
    importContacts: (a: { text: string; lines: number[]; group?: string }) => s().tx(() => {
      const rows = previewImport(a.text, s().contacts()).rows.filter(r => a.lines.includes(r.line) && !r.problem);
      const name = a.group?.trim(), group = name ? s().groups().find(g => g.name.toLowerCase() === name.toLowerCase()) ?? s().saveGroup({ name }) : null;
      for (const r of rows) {
        const c = s().addContact({ name: r.name, phone: r.phone, email: r.email, address: r.address, role: r.role, source: r.source });
        if (group) s().setMember(group.id, c.id, true);
      }
      return rows.length;
    }),

    logTouch: (a: { contactId: number; kind: Touch; day?: string | null }) => s().logTouch(a.contactId, a.kind, a.day),
    undoTouch: (a: { id: number; before: string | null }) => s().undoTouch(a.id, a.before),

    groups: () => s().groups(),
    group: (a: { id: number }) => ({
      group: s().getGroup(a.id), memberIds: s().memberIds(a.id), contacts: s().contacts().map(c => ({ id: c.id, name: c.name, lastContact: c.lastContact })), recipients: s().recipients(a.id),
      drafts: s().drafts({ groupId: a.id }).map(d => desk.view(d)), ideas: seasonIdeas(+s().today().slice(5, 7)),
    }),
    saveGroup: (a: { id?: number; name: string; everyDays?: number | null }) => s().saveGroup(a),
    deleteGroup: (a: { id: number }) => s().deleteGroup(a.id),
    setMember: (a: { groupId: number; contactId: number; on: boolean }) => s().setMember(a.groupId, a.contactId, a.on),
    /** The same date and reason for several people she ticked by name. Never changes a no. */
    recordEmailPermission: (a: { ids: number[]; obtainedAt: string; source: string }) => s().tx(() => {
      for (const id of a.ids) if (s().getContact(id).permissions.email.status === 'unknown') s().setPermission(id, 'email', 'yes', a.obtainedAt, a.source);
    }),
    draftGroup: (a: { groupId: number; topic: string }) => desk.draftGroup(a.groupId, a.topic),

    addTask: (a: { title: string; due?: string | null; kind?: TaskKind; contactId?: number | null; side?: Side | null }) => { s().addTask(a); },
    updateTask: (a: { id: number; title?: string; due?: string | null; done?: boolean }) => s().updateTask(a.id, a),

    properties: () => s().properties(),
    property: (a: { id: number }) => ({ property: s().getProperty(a.id), drafts: s().drafts({ propertyId: a.id }).filter(d => !d.contactId).map(d => desk.view(d)), launch: lists.find('launch', { propertyId: a.id }) }),
    addProperty: (a: { address: string; city?: string; zip?: string }) => s().addProperty(a),
    deleteProperty: (a: { id: number }) => s().deleteProperty(a.id),
    saveFact: (a: Omit<Fact, 'id'> & { id?: number }) => s().saveFact(a),
    deleteFact: (a: { id: number }) => s().deleteFact(a.id),
    updateListing: (a: { propertyId: number; patch: Partial<Listing> }) => s().updateListing(a.propertyId, a.patch),

    draftFollowUp: (a: { contactId: number; goal: string; channel: 'text' | 'email' | 'letter'; purpose: Purpose; side?: Side | null }) => desk.draftFollowUp(a.contactId, a.goal, a),
    draftListing: (a: { propertyId: number; formats: AdType[] }) => desk.draftListing(a.propertyId, a.formats),
    blankDraft: (a: Pick<Draft, 'type' | 'purpose' | 'contactId' | 'propertyId'> & { groupId?: number }) => desk.view(s().addDraft({ ...a, subject: '', body: '' })),
    updateDraft: (a: { id: number; patch: Partial<Pick<Draft, 'subject' | 'body' | 'purpose' | 'confirmed'>> }) => desk.view(s().updateDraft(a.id, a.patch)),
    reviewDraft: (a: { id: number }) => desk.review(a.id),
    approveDraft: (a: { id: number; body: string }) => desk.approve(a.id, a.body),
    copyDraft: (a: { id: number }) => { h.copy(desk.release(a.id).text); },
    emailDraft: async (a: { id: number }) => { const r = desk.release(a.id); await h.email(r.to || (r.bcc.length ? s().settings().email : ''), r.subject, r.text, r.bcc); },
    copyAddresses: (a: { id: number }) => { h.copy(desk.release(a.id).bcc.join(', ')); },
    markSent: (a: { id: number }) => desk.markSent(a.id),
    deleteDraft: (a: { id: number }) => s().deleteDraft(a.id),

    // ---- Deals
    deals: () => deals.list(),
    deal: (a: { id: number }) => ({ ...deals.get(a.id), checklist: deals.checklist(a.id) }),
    addDeal: (a: { name: string; side: Side; contactId?: number | null }) => deals.create(a),
    /** `pages` is text the window read from a PDF. The file itself is never copied or sent anywhere. */
    addDocument: (a: { dealId: number | null; name?: string; side?: Side | null; contactId?: number | null; kind: DocKind; fileName: string; pages: string[] }) => deals.addDocument(a),
    updateDeal: (a: { id: number; patch: { name?: string; side?: Side; contactId?: number | null; status?: DealStatus; skipDays?: string[] } }) => deals.update(a.id, a.patch),
    deleteDeal: (a: { id: number }) => deals.remove(a.id),
    saveParties: (a: { dealId: number; parties: { id?: number; role: Side; name: string }[] }) => deals.saveParties(a.dealId, a.parties),
    markPageRead: (a: { documentId: number; page: number; checked: boolean }) => deals.markPageRead(a.documentId, a.page, a.checked),
    previewDate: (a: { dealId: number; input: DeadlineInput }) => deals.preview(a.dealId, a.input),
    confirmDate: (a: { dealId: number; id: number | null; input: DeadlineInput; seen: string | null }) => deals.confirm(a.dealId, a.id, a.input, a.seen),
    acceptMove: (a: { id: number; seen: string }) => deals.acceptMove(a.id, a.seen),
    setDateState: (a: { id: number; state: 'open' | 'mention' | 'dropped' }) => deals.setState(a.id, a.state),
    dateDone: (a: { id: number; done: boolean }) => deals.setDone(a.id, a.done),

    // ---- checklists
    startList: (a: { kind: ListKind; owner: ListOwner }) => { lists.create(a.kind, a.owner); },
    addItem: (a: { listId: number; text: string }) => { lists.addItem(a.listId, a.text); },
    updateItem: (a: { id: number; text?: string; done?: boolean }) => lists.updateItem(a.id, a),
    moveItem: (a: { id: number; by: 1 | -1 }) => lists.moveItem(a.id, a.by),
    deleteItem: (a: { id: number }) => lists.deleteItem(a.id),
    saveListAsStart: (a: { listId: number }) => lists.saveAsStart(a.listId),
    setListReviewed: (a: { kind: ListKind; on: boolean }) => lists.setReviewed(a.kind, a.on),

    // ---- Buyers & Sellers
    buyer: (a: { id: number }) => {
      const showings = sides.showings({ contactId: a.id });
      return { contact: s().getContact(a.id), needs: sides.needs(a.id), showings, summary: sides.summary(showings), offers: sides.offers({ contactId: a.id }).map(o => ({ ...o, checklist: lists.find('offer', { offerId: o.id }) })), costs: COSTS.buyer };
    },
    seller: (a: { id: number }) => ({
      contact: s().getContact(a.id), plan: sides.plan(a.id), agenda: lists.find('appointment', { contactId: a.id }), questions: LEAD_QUESTIONS.seller, costs: COSTS.seller,
      drafts: s().drafts({ contactId: a.id }).filter(d => d.propertyId).map(d => desk.view(d)),
      homes: sides.homesOf(a.id).map(p => { const showings = sides.showings({ propertyId: p.id }); return { id: p.id, address: p.address, showings, summary: sides.summary(showings), offers: sides.offers({ propertyId: p.id }), launch: lists.find('launch', { propertyId: p.id }) }; }),
      unclaimed: s().properties().filter(p => !p.listing.sellerId).map(p => ({ id: p.id, address: p.address })),
    }),
    addNeed: (a: { contactId: number; kind: NeedKind; need: string }) => sides.addNeed(a.contactId, a.kind, a.need),
    deleteNeed: (a: { id: number }) => sides.deleteNeed(a.id),
    saveShowing: (a: Parameters<Sides['saveShowing']>[0]) => sides.saveShowing(a),
    deleteShowing: (a: { id: number }) => sides.deleteShowing(a.id),
    saveOffer: (a: Parameters<Sides['saveOffer']>[0]) => sides.saveOffer(a),
    deleteOffer: (a: { id: number }) => sides.deleteOffer(a.id),
    savePlan: (a: { contactId: number; patch: Partial<SellerPlan> }) => sides.savePlan(a.contactId, a.patch),
    pricePoints: (a: { contactId: number }) => sides.pricePoints(a.contactId),
    draftUpdate: (a: { propertyId: number; plain?: boolean }) => sides.draftUpdate(a.propertyId, a.plain),

    settings: () => s().settings(),
    saveSettings: (a: Partial<Settings>) => s().saveSettings(a),
    confirmBroker: (a: { name: string }) => s().confirmBroker(a.name),
    modelStatus: () => model.status(),
    protection: () => h.protection(),
    backups: () => h.listBackups(),
    backupNow: () => h.backup(),
    restore: (a: { name: string }) => h.restore(a.name),
    exportCsv: () => h.exportCsv(),
    showDataFolder: () => h.showDataFolder(),
    loadSample: () => { if (!h.sample) throw new UserError('Sample data is only for development.'); h.sample(); },
  };
}
export type WindowApi = ReturnType<typeof windowApi>;
/** Reads don't change anything, so they don't need to refresh the window. */
export const READS = new Set<string>(['home', 'firstOpenToday', 'propose', 'contacts', 'contact', 'groups', 'group', 'previewImport', 'properties', 'property', 'deals', 'deal', 'previewDate', 'buyer', 'seller', 'settings', 'modelStatus', 'protection', 'backups', 'exportCsv', 'showDataFolder']);
