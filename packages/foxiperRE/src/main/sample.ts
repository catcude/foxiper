import { addDays } from '../core/dates.ts';
import type { Desk } from '../core/desk.ts';
import { UserError } from '../core/types.ts';

/** Made-up people and a made-up house, for development builds. */
export function loadSample(desk: Desk) {
  const s = desk.store;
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

    // A made-up contract, part way through being checked.
    const { deals, sides, lists } = desk, deal = deals.create({ name: '88 Sample Ct, Round Rock', side: 'buyer', contactId: elena.id });
    const paper = (kind: string, file: string, pages: number, unreadable: object[], weekend: object[]) => s.insert('deal_documents', { deal_id: deal, kind, file_name: file, text_hash: file, pages, unreadable: JSON.stringify(unreadable), weekend: JSON.stringify(weekend), added_at: s.now() });
    const contract = paper('contract', 'made-up-contract.pdf', 5, [{ page: 4, why: 'It has little or no text I can read. It may be a scan or a picture.', checked: false }], [{ page: 2, clause: 'If the last day falls on a Saturday, Sunday, or legal holiday, the time is extended to the next day that is none of those.' }]);
    for (const [role, name] of [['seller', 'June Park'], ['buyer', 'Elena Garcia']] as const) s.insert('deal_parties', { deal_id: deal, role, name, page: 1, clause: 'The parties to this contract are June Park (Seller) and Elena Garcia (Buyer).' });
    const found = (label: string, page: number, clause: string, words: string, x: Record<string, string | number | null>) => s.insert('deadlines', { deal_id: deal, document_id: contract, label, contract_page: page, clause, words, counting_rule: 'calendar', ...x });
    const start = found('Effective date', 5, 'EXECUTED on the day written here (Effective Date).', 'day written here', { counting_rule: 'fixed', date: d(-3), role: 'event' });
    const close = found('Closing', 3, 'The closing of the sale will be on or before the day written here.', 'day written here', { counting_rule: 'fixed', date: d(30) });
    const option = found('Option period ends', 2, 'Buyer may terminate this contract by giving notice to Seller within 7 days after the Effective Date.', '7 days', { days: 7, trigger_event: 'Effective Date', trigger_id: start });
    found('Object to the title commitment', 3, 'Buyer must object to the title commitment within 5 business days after Buyer receives it.', '5 business days', { days: 5, counting_rule: 'business', trigger_event: 'Buyer receives it' });
    const walk = found('Final walk-through', 3, 'Final walk-through is 2 days before closing.', '2 days', { days: 2, direction: 'before', trigger_event: 'closing', trigger_id: close });
    found('', 3, 'The lead paint notice describes a 10 day period under other rules.', '10 day', { days: 10, state: 'mention' });
    const yes = (id: number, label: string, x: object) => { const input = { label, rule: 'calendar' as const, ...x }; deals.confirm(deal, id, input, deals.preview(deal, input).date); };
    yes(start, 'Effective date', { rule: 'fixed', date: d(-3) }); yes(close, 'Closing', { rule: 'fixed', date: d(30) }); yes(option, 'Option period ends', { days: 7, triggerId: start, time: '5:00 p.m.' }); yes(walk, 'Final walk-through', { days: 2, direction: 'before', triggerId: close });
    const change = paper('amendment', 'made-up-amendment.pdf', 1, [], []);
    s.insert('deadlines', { deal_id: deal, document_id: change, label: 'Closing', contract_page: 1, clause: 'The date for closing is changed to the day written here.', words: 'day written here', counting_rule: 'fixed', date: d(44), replaces_id: close });
    const list = lists.create('contract_buyer', { dealId: deal }); for (const i of list.items.slice(0, 3)) lists.updateItem(i.id, { done: true });

    for (const [kind, need] of [['must', 'Three bedrooms'], ['must', 'Room for a desk'], ['nice', 'A covered patio'], ['budget', 'Up to $425,000'], ['commute', 'Under 20 minutes to work']] as const) sides.addNeed(elena.id, kind, need);
    const seen = sides.saveShowing({ contactId: elena.id, address: '412 Maple St', date: d(-2), time: '16:30' }); sides.saveShowing({ id: seen, status: 'done', liked: 'The yard', concerns: 'Age of the roof', verdict: 'maybe' });
    sides.saveShowing({ contactId: elena.id, address: '9 Birch Ln', date: d(0), time: '17:15' });
    const bid = sides.saveOffer({ contactId: elena.id, address: '412 Maple St', price: '405,000', costs: { down: '10%', closing: '9,500', credit: '4,000' }, terms: { earnest: '$4,000', financing: 'Conventional loan' } }); lists.create('offer', { offerId: bid });
    s.updateListing(p.id, { sellerId: june.id });
    sides.savePlan(june.id, { meetDate: d(2), meetTime: '18:00', place: 'Kitchen table', price: '$425,000', reasons: 'Kitchen updated in 2022. Two pecan trees out back.', answers: { 'What has you thinking about selling?': 'New job in another city' } });
    for (const [n, by, liked, concerns, verdict] of [[-3, 'Priya Nair', 'Light in the kitchen', 'Age of the roof', 'maybe'], [-1, 'Ben Whitlock', 'The yard', 'Small second bath', 'no']] as const) sides.saveShowing({ id: sides.saveShowing({ propertyId: p.id, shownBy: by, date: d(n) }), status: 'done', liked, concerns, verdict });
    sides.saveOffer({ propertyId: p.id, label: 'Priya Nair’s buyer', price: '415,000', answerBy: d(1), costs: { credit: '5,000', listing: '3%', title: '2,400' }, terms: { earnest: '$4,000', financing: 'Conventional loan', closing: 'In 30 days' } });
    sides.saveOffer({ propertyId: p.id, label: 'Ben Whitlock’s buyer', price: '408,000', answerBy: d(1), costs: { credit: '0', listing: '3%', title: '2,400' }, terms: { earnest: '$8,000', financing: 'Cash', closing: 'In 14 days' } });
    lists.create('launch', { propertyId: p.id }); lists.create('appointment', { contactId: june.id });
  });
}
