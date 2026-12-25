import { addDays } from '../core/dates.ts';
import type { Store } from '../core/store.ts';
import { UserError } from '../core/types.ts';

/** Made-up people and a made-up house, for development builds. */
export function loadSample(s: Store) {
  if (s.contacts().length || s.properties().length) throw new UserError('Sample data only goes into an empty app.');
  const d = (n: number) => addDays(s.today(), n);
  s.tx(() => {
    s.saveSettings({ agentName: 'Rosa', licensedName: 'Rosa Example', brokerName: 'Sample Oak Realty LLC', phone: '512-555-0142', email: 'rosa@example.com', mailAddress: 'PO Box 100, Round Rock, TX 78664', mlsLimit: 1024 });
    s.confirmBroker('Sample Oak Realty LLC');
    const elena = s.addContact({ name: 'Elena Garcia', role: 'buyer', phone: '512-555-0118', email: 'elena@example.com', source: 'Open house', buyerStage: 'Touring homes' });
    const theo = s.addContact({ name: 'Theo Okafor', role: 'both', phone: '512-555-0163', email: 'theo@example.com', source: 'Referral', buyerStage: 'Waiting to sell first', sellerStage: 'Preparing to list' });
    const june = s.addContact({ name: 'June Park', role: 'seller', phone: '512-555-0177', source: 'Past client', lastContact: d(-41) });
    s.setPermission(elena.id, 'email', 'yes', d(-20), 'Sign-in sheet at the Birch Ln open house');
    s.setPermission(elena.id, 'text', 'yes', d(-20), 'Sign-in sheet at the Birch Ln open house');
    s.setPermission(theo.id, 'email', 'yes', d(-12), 'Asked for updates by email');
    s.setPermission(june.id, 'text', 'no', d(-41), 'Prefers calls');
    s.addInteraction({ contactId: elena.id, side: 'buyer', kind: 'showing', happenedAt: d(-2), rawNote: 'Showed 412 Maple. Liked the yard, worried about the roof. Told her I would find out how old it is.', summary: 'Toured 412 Maple St. Liked the yard and asked about the age of the roof.', stated: ['Liked the yard', 'Worried about the roof'] });
    s.addInteraction({ contactId: theo.id, side: 'seller', kind: 'call', happenedAt: d(-5), rawNote: 'Wants to list in spring after painting.', summary: 'Plans to list in spring, after painting.', stated: ['Wants to paint before listing'] });
    const ben = s.addContact({ name: 'Ben Whitlock', phone: '512-555-0190', email: 'ben@example.com', address: '88 Sample Ct, Round Rock, TX 78664', source: 'Past client', lastContact: d(-120) });
    s.setPermission(ben.id, 'email', 'yes', d(-300), 'Said yes at closing');
    const home = s.saveGroup({ name: 'Homeowners' }), rent = s.saveGroup({ name: 'Renters', everyDays: 180 });
    for (const c of [ben, june, theo]) s.setMember(home.id, c.id, true);
    s.setMember(rent.id, s.addContact({ name: 'Priya Nair', email: 'priya@example.com', source: 'Helped her find a rental', lastContact: d(-200) }).id, true);
    s.addTask({ title: 'Send Elena the roof age and repair history', due: d(0), kind: 'promise', contactId: elena.id, side: 'buyer' });
    s.addTask({ title: 'Painter’s quote due back', due: d(3), kind: 'deadline', contactId: theo.id, side: 'seller' });
    s.addTask({ title: 'Order sign for Maple St', due: d(1) });
    const p = s.addProperty({ address: '412 Maple St', city: 'Round Rock', zip: '78664' });
    s.updateListing(p.id, { status: 'active', agreementEnd: d(60) });
    const facts: [string, string, boolean][] = [['Bedrooms', '3', true], ['Bathrooms', '2', true], ['Living area', '1,840 sq ft', true], ['Yard', 'Fenced back yard with two pecan trees', true], ['Entry', 'Step-free entry', true], ['Kitchen', 'Kitchen updated in 2022 with an island', true], ['Roof', 'Replaced in 2021', false]];
    for (const [label, value, verified] of facts) s.saveFact({ propertyId: p.id, key: '', label, value, verified, source: 'seller' });
    const f = s.getProperty(p.id).facts;
    const lines = ['Three bedrooms and two baths across 1,840 square feet.', 'The kitchen was updated in 2022 and has an island.', 'Out back, a fenced yard holds two pecan trees and a pool.', 'Perfect for a young family.'];
    s.addDraft({ type: 'mls', purpose: 'marketing', contactId: null, propertyId: p.id, subject: '', body: lines.join(' '), citations: [{ sentence: lines[0]!, factIds: [f[0]!.id, f[1]!.id, f[2]!.id] }, { sentence: lines[1]!, factIds: [f[5]!.id] }] });
    s.addDraft({ type: 'follow_up_email', purpose: 'service', contactId: elena.id, propertyId: null, subject: 'The roof on Maple St', body: 'Hi Elena,\n\nThanks for walking through Maple St with me. You asked about the roof, so I’m getting its age and repair history from the seller and will send it over.\n\nWas there anything else on your mind after seeing it?' });
  });
}
