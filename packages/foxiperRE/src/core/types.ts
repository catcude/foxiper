export type Side = 'buyer' | 'seller';
export type Role = Side | 'both' | 'other';
export type Channel = 'call' | 'text' | 'email';
export type PermissionStatus = 'unknown' | 'yes' | 'no';
export type TaskKind = 'promise' | 'deadline' | 'follow_up' | 'todo';
export type AdType = 'mls' | 'caption' | 'buyer_email' | 'flyer';
export type DraftType = AdType | 'follow_up_text' | 'follow_up_email' | 'letter' | 'group_email';
export type Purpose = 'marketing' | 'service';
export type InteractionKind = 'call' | 'showing' | 'meeting' | 'text' | 'email' | 'letter' | 'visit' | 'note';
/** Ways of being in touch she can log with one press. */
export const TOUCHES = ['call', 'text', 'email', 'meeting', 'letter', 'visit'] as const;
export type Touch = (typeof TOUCHES)[number];
export type FactSource = 'seller' | 'own_visit' | 'tax_record' | 'survey' | 'document' | 'other';

export interface Permission { channel: Channel; status: PermissionStatus; obtainedAt: string | null; source: string | null }
export interface Contact {
  id: number; name: string; role: Role; phone: string; email: string; address: string; source: string;
  buyerStage: string; sellerStage: string; nextStep: string; nextStepDue: string | null;
  lastContact: string | null; optedOut: boolean; doNotContact: boolean; createdAt: string;
  permissions: Record<Channel, Permission>;
}
export interface Interaction {
  id: number; contactId: number; side: Side | null; kind: InteractionKind; happenedAt: string;
  rawNote: string; summary: string; stated: string[];
  /** Sent to a whole group. Kept in their history, but it isn't the same as talking to them. */
  toGroup: boolean;
}
export interface Group { id: number; name: string; everyDays: number | null; members: number }
export interface Recipients { to: { id: number; name: string; email: string }[]; out: { id: number; name: string; why: 'permission' | 'opted_out' | 'refused' | 'no_email' }[] }
export interface Task {
  id: number; title: string; due: string | null; kind: TaskKind; contactId: number | null; contactName: string | null;
  propertyId: number | null; side: Side | null; doneAt: string | null; createdAt: string;
}
export interface Property { id: number; address: string; city: string; zip: string; createdAt: string }
export interface Fact {
  id: number; propertyId: number; key: string; label: string; value: string; source: FactSource; verified: boolean;
}
export type ListingStatus = 'prep' | 'active' | 'pending' | 'closed' | 'withdrawn';
export interface Listing {
  id: number; propertyId: number; status: ListingStatus; otherBroker: string; otherBrokerPermission: boolean;
  agreementEnd: string | null; closingDate: string | null;
  /** The person in People this home belongs to. */
  sellerId: number | null;
}
export interface PropertyDetail extends Property { facts: Fact[]; listing: Listing }

export interface Citation { sentence: string; factIds: number[] }
export interface Concern { quote: string; reason: string; suggestion: string }
export interface Review { hash: string; concerns: Concern[]; at: string; model: string }

export type DraftStatus = 'draft' | 'approved';
export interface Draft {
  id: number; type: DraftType; purpose: Purpose; contactId: number | null; propertyId: number | null; groupId: number | null;
  subject: string; body: string; citations: Citation[]; confirmed: string[]; review: Review | null;
  skill: string; skillVersion: string; status: DraftStatus; approvedBy: string | null; approvedAt: string | null;
  approvedHash: string | null; usedAt: string | null; sentAt: string | null; createdAt: string; updatedAt: string;
}
export interface Issue {
  code: string; message: string; fix?: string;
  /** Exact text in the draft this refers to, for highlighting. */
  quote?: string;
  /** The sentence can be cleared by her saying it makes no factual claim. */
  confirmable?: boolean;
}
export interface CheckResult { blocks: Issue[]; warnings: Issue[]; summary: string }
export interface DraftView extends Draft { check: CheckResult; signature: string; contactName: string | null; address: string | null; groupName: string | null; recipients: number | null }

export interface Answer { text: string; date: string | null }
export interface Settings {
  agentName: string; licensedName: string; teamName: string; phone: string; email: string; website: string; mailAddress: string; weeklyReach: number;
  brokerName: string; brokerConfirmedAt: string | null;
  mlsName: string; mlsLimit: number | null; mlsBrokerInRemarks: 'unknown' | 'required' | 'forbidden';
  writingSamples: string[];
  brokerAiAnswer: Answer; mlsAiAnswer: Answer;
  modelUrl: string; modelName: string;
  lastOpenedDay: string | null;
}

export interface QueueItem { contactId: number; name: string; role: Role; reason: string; kind: 'promise' | 'deadline' | 'quiet'; due: string | null; overdue: boolean; taskId: number | null }

export interface ProposedTask { title: string; due: string | null; duePhrase: string | null; kind: TaskKind }
export interface NameMatch { id: number; name: string; role: Role; hint: string }
export interface Proposal {
  id: number | null; note: string; personName: string | null; matches: NameMatch[]; contactId: number | null; side: Side | null;
  kind: InteractionKind; summary: string; stated: string[]; tasks: ProposedTask[];
  followUp: { channel: 'text' | 'email'; goal: string } | null;
  removed: string[]; usedModel: boolean; notice: string | null; createdAt: string;
}
export const SCREENS = ['today', 'people', 'listings', 'deals', 'sides', 'settings'] as const;
export type Screen = (typeof SCREENS)[number];

/** An error whose message is written for her, not for a developer. */
export class UserError extends Error {
  constructor(message: string, public code = 'invalid') { super(message); this.name = 'UserError'; }
}
