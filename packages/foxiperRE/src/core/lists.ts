import type { Store } from './store.ts';
import { UserError } from './types.ts';

export type ListKind = 'contract_buyer' | 'contract_seller' | 'offer' | 'launch' | 'appointment';
export type ListOwner = { dealId: number } | { propertyId: number } | { contactId: number } | { offerId: number };
export interface ChecklistItem { id: number; text: string; done: boolean }
export interface Checklist { id: number; kind: ListKind; items: ChecklistItem[]; reviewedAt: string | null; own: boolean }

/** Starting points, written for this app. They name no legal deadline or rule, because the contract and her broker decide those. */
export const STARTS: Record<ListKind, string[]> = {
  contract_buyer: [
    'Save the signed contract and every addendum where your broker wants them', 'Check every date in Deals against the contract itself', 'Send the contract to the title company', 'Get proof the earnest money was delivered',
    'Get proof any option fee was delivered', 'Remind your buyer to talk to their lender', 'Book the inspection', 'Decide on repairs or a way out before the option period ends', 'Put any agreed repairs in a signed amendment',
    'Read the title commitment and note the date to object', 'Find out whether a survey exists or a new one is needed', 'Get the HOA documents, if there’s an HOA', 'Check that the appraisal is ordered', 'Ask the lender whether the loan is approved',
    'Remind your buyer to set up home insurance and utilities', 'Tell your buyer to phone the title company, at a number they already trust, before wiring money', 'Go over the settlement figures', 'Do the final walk-through', 'Confirm the closing time and what to bring',
    'Hand over the keys', 'Send the final paperwork to your broker',
  ],
  contract_seller: [
    'Save the signed contract and every addendum where your broker wants them', 'Check every date in Deals against the contract itself', 'Update the listing’s status in your MLS', 'Send the contract to the title company', 'Get proof the earnest money was delivered',
    'Get proof any option fee was delivered to the right place', 'Send the disclosures and documents the contract asks for', 'Find the seller’s survey, if they have one', 'Set up access for the inspection', 'Go over any repair request with your seller',
    'Put any agreed repairs in a signed amendment', 'Get receipts for finished repairs', 'Set up access for the appraisal', 'Ask the buyer’s agent how the loan is going', 'Remind your seller to plan their move and utilities',
    'Tell your seller to phone the title company, at a number they already trust, before sending bank details', 'Go over the settlement figures', 'Confirm the closing time and what to bring', 'Collect keys, remotes and codes', 'Take down the sign and lockbox', 'Send the final paperwork to your broker',
  ],
  offer: [
    'Representation agreement signed', 'Pre-approval or proof of funds is current', 'Names spelled the way the buyer signs', 'Price and terms agreed with your buyer', 'Read the seller’s disclosure with your buyer', 'Ask the listing agent what matters to the seller',
    'Closing date works for the buyer’s lender', 'Earnest money and option terms filled in', 'Seller credits written in, if any', 'Broker compensation written the way your broker requires', 'Every addendum the deal needs is attached', 'No blanks left in the form',
    'Buyer has read it and signed it', 'Time to answer written down', 'Sent, and the listing agent confirmed they have it',
  ],
  launch: [
    'Listing agreement signed', 'Seller’s disclosure filled in by the seller', 'Broker’s requirements for ads checked', 'Facts entered and checked in Listings', 'Repairs and touch-ups finished', 'Photos taken', 'Survey and HOA documents found, if there are any',
    'Showing instructions agreed with the seller', 'Lockbox and sign up', 'MLS description approved', 'MLS entry checked line by line', 'Flyer and captions approved', 'Weekly update day agreed with the seller',
  ],
  appointment: [
    'Hear why they’re selling, and by when', 'Walk through the home together', 'Ask the discovery questions', 'Talk through your price and your reasons', 'Explain how you’ll market the home', 'Go over costs, using their own numbers', 'Explain your fee and your agreement',
    'Agree what to fix or leave alone', 'Agree the next step and a date',
  ],
};
const COLUMN = { dealId: 'deal_id', propertyId: 'property_id', contactId: 'contact_id', offerId: 'offer_id' } as const;

export class Lists {
  constructor(private getStore: () => Store) {}
  private get s() { return this.getStore(); }
  private start(kind: ListKind) {
    if (!Object.hasOwn(STARTS, kind)) throw new UserError('I don’t have that checklist.');
    const r = this.s.one('SELECT * FROM checklist_starts WHERE kind = ?', kind);
    return { items: r?.items ? (JSON.parse(r.items) as string[]) : STARTS[kind], own: !!r?.items, reviewedAt: (r?.reviewed_at ?? null) as string | null };
  }
  /** The list for one deal, offer, home or person, or null if she hasn't started one. */
  find(kind: ListKind, owner: ListOwner): Checklist | null {
    const [[k, id]] = Object.entries(owner) as [[keyof typeof COLUMN, number]];
    const r = this.s.one(`SELECT id FROM checklists WHERE kind = ? AND ${COLUMN[k]} = ?`, kind, id);
    return r ? this.get(r.id) : null;
  }
  get(id: number): Checklist {
    const r = this.s.one('SELECT * FROM checklists WHERE id = ?', id);
    if (!r) throw new UserError('That checklist is gone.', 'not_found');
    const { reviewedAt, own } = this.start(r.kind);
    return { id, kind: r.kind, reviewedAt, own, items: this.s.all('SELECT * FROM checklist_items WHERE checklist_id = ? ORDER BY position, id', id).map(i => ({ id: i.id, text: i.text, done: !!i.done_at })) };
  }
  create(kind: ListKind, owner: ListOwner): Checklist {
    const there = this.find(kind, owner);
    if (there) return there;
    const [[k, id]] = Object.entries(owner) as [[keyof typeof COLUMN, number]], { items } = this.start(kind);
    return this.s.tx(() => {
      const list = this.s.insert('checklists', { kind, [COLUMN[k]]: id, created_at: this.s.now() });
      items.forEach((text, position) => this.s.insert('checklist_items', { checklist_id: list, text, position }));
      return this.get(list);
    });
  }
  addItem(id: number, text: string): Checklist {
    this.get(id);
    this.text(text);
    this.s.insert('checklist_items', { checklist_id: id, text: text.trim(), position: (this.s.one('SELECT max(position) AS n FROM checklist_items WHERE checklist_id = ?', id)?.n ?? -1) + 1 });
    return this.get(id);
  }
  private text(t: string) { if (!t?.trim()) throw new UserError('Write a few words first.'); this.s.guard(t); }
  updateItem(id: number, p: { text?: string; done?: boolean }) {
    if (p.text !== undefined) { this.text(p.text); this.s.run('UPDATE checklist_items SET text = ? WHERE id = ?', p.text.trim(), id); }
    if (p.done !== undefined) this.s.run('UPDATE checklist_items SET done_at = ? WHERE id = ?', p.done ? this.s.now() : null, id);
  }
  moveItem(id: number, by: 1 | -1) {
    const i = this.s.one('SELECT * FROM checklist_items WHERE id = ?', id);
    if (!i) return;
    const ids = this.get(i.checklist_id).items.map(x => x.id), at = ids.indexOf(id), to = at + by;
    if (to < 0 || to >= ids.length) return;
    [ids[at], ids[to]] = [ids[to]!, ids[at]!];
    this.s.tx(() => ids.forEach((x, n) => this.s.run('UPDATE checklist_items SET position = ? WHERE id = ?', n, x)));
  }
  deleteItem(id: number) { this.s.run('DELETE FROM checklist_items WHERE id = ?', id); }
  /** Her version becomes what new lists of this kind start with. A changed list hasn't been reviewed yet. */
  saveAsStart(id: number) {
    const l = this.get(id);
    if (!l.items.length) throw new UserError('Add at least one line first.');
    this.s.run('INSERT INTO checklist_starts (kind, items, reviewed_at) VALUES (?, ?, NULL) ON CONFLICT(kind) DO UPDATE SET items = excluded.items, reviewed_at = NULL', l.kind, JSON.stringify(l.items.map(i => i.text)));
  }
  setReviewed(kind: ListKind, on: boolean) {
    this.start(kind);
    this.s.run('INSERT INTO checklist_starts (kind, items, reviewed_at) VALUES (?, NULL, ?) ON CONFLICT(kind) DO UPDATE SET reviewed_at = excluded.reviewed_at', kind, on ? this.s.today() : null);
  }
}
