import { addDays } from '../core/dates.ts';
import { previewImport } from '../core/csv.ts';
import type { BackupInfo } from '../core/backup.ts';
import type { Desk } from '../core/desk.ts';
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
  const { desk, model } = h, s = () => desk.store;
  return {
    home: () => {
      const t = todayView(s()), views = s().drafts()
        // An approved message stays here until she says it went out, so she can still copy it.
        .filter(d => d.status === 'draft' || ((d.contactId || d.groupId) && !d.sentAt && d.updatedAt.slice(0, 10) >= addDays(t.today, -7))).map(d => desk.view(d));
      const st = s().settings();
      return {
        ...t, settings: st, proposals: s().proposals(), drafts: views, hasPeople: s().contacts().length > 0, hasListings: s().properties().length > 0, canLoadSample: !!h.sample,
        // The house lights a room only for these.
        waiting: {
          today: s().proposals().length + t.due.filter(x => x.due && x.due <= t.today).length,
          people: t.queue.filter(q => q.kind !== 'quiet' && q.due && q.due <= t.today).length + views.filter(v => (v.contactId || v.groupId) && v.status === 'draft').length,
          listings: views.filter(v => v.propertyId).length, deals: 0, sides: 0,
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
    property: (a: { id: number }) => ({ property: s().getProperty(a.id), drafts: s().drafts({ propertyId: a.id }).map(d => desk.view(d)) }),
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
export const READS = new Set<string>(['home', 'firstOpenToday', 'propose', 'contacts', 'contact', 'groups', 'group', 'previewImport', 'properties', 'property', 'settings', 'modelStatus', 'protection', 'backups', 'exportCsv', 'showDataFolder']);
