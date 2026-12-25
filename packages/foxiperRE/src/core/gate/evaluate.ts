import { addDays, daysBetween } from '../dates.ts';
import type { AdType, CheckResult, Contact, Draft, DraftType, Issue, PropertyDetail, Settings } from '../types.ts';
import { checkFacts } from './facts.ts';
import { fairHousing } from './fairhousing.ts';
import { checkRemarks } from './remarks.ts';
import { digits, hashText, normal } from './text.ts';

const NUMBER = /\$?\d[\d,.]*\d%?|\d+%?|\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/gi;

const PLACEHOLDER = /\[[^\]\n]{1,60}\]|\{\{?[^}\n]{1,60}\}\}?|<(?:your|agent|client|name|insert)[^>\n]{0,40}>|_{4,}|\bX{3,}\b/gi;

export const AD_TYPES: AdType[] = ['mls', 'caption', 'buyer_email', 'flyer'];
/** A group email gets the same wording review as an ad, because it reaches as many people. */
export const needsReview = (t: DraftType): boolean => isAd(t) || t === 'group_email';
export const isAd = (t: DraftType): t is AdType => (AD_TYPES as string[]).includes(t);

const ACCESS = /step-free|no-step|zero-step|stair-free|ramp|elevator|wide(?:ned)? (?:door|hall)|roll-in|grab bars?|single[- ](?:story|level)|first-floor/i;

/** The identity lines are added by code, so the model can neither forget nor misspell the broker. */
export function signature(type: DraftType, s: Settings, p?: PropertyDetail | null): string {
  if (type === 'mls') return '';
  const who = s.teamName || s.licensedName || s.agentName;
  const lines = [[who, s.brokerName].filter(Boolean).join(', ')];
  if (type === 'letter') return [lines[0], s.phone].filter(Boolean).join('\n');
  if (type !== 'follow_up_text' && type !== 'caption') lines.push([s.phone, s.email, s.website].filter(Boolean).join(' · '));
  if (p?.listing.otherBroker) lines.push(`Listed by ${p.listing.otherBroker}`);
  if (type === 'group_email') lines.push(s.mailAddress, 'Don’t want these? Reply "stop" and I’ll take you off the list.');
  if (type === 'flyer') lines.push('Equal Housing Opportunity');
  return lines.filter(Boolean).join('\n');
}
export const fullText = (d: Pick<Draft, 'body' | 'type'>, sig: string) => [d.body.trim(), sig].filter(Boolean).join('\n\n');
export const reviewHash = (d: Pick<Draft, 'subject' | 'body'>) => hashText(d.subject, d.body);

export interface CheckContext {
  settings: Settings; today: string; contact: Contact | null; property: PropertyDetail | null;
  /** What the app knows about this person, for spotting numbers a draft made up. */
  history?: string;
  /** How many people a group email can go to right now. */
  recipients?: number;
}

/** Every rule that decides whether a draft may leave the app. Pure: same input, same answer, no model involved. */
export function evaluateDraft(d: Draft, ctx: CheckContext): CheckResult {
  const { settings: s, contact: c, property: p, today } = ctx;
  const blocks: Issue[] = [], warnings: Issue[] = [];
  const text = `${d.subject}\n${d.body}`;
  const ad = isAd(d.type);

  if (!d.body.trim()) blocks.push({ code: 'empty', message: 'There’s nothing written yet.' });
  for (const quote of new Set(text.match(PLACEHOLDER) ?? [])) blocks.push({ code: 'placeholder', message: `"${quote}" is a blank that was never filled in.`, fix: 'Fill it in or take it out.', quote });

  // Who may be contacted
  if (c) {
    const channel = d.type === 'follow_up_text' ? 'text' : 'email';
    const status = c.permissions[channel].status;
    if (c.doNotContact) blocks.push({ code: 'do_not_contact', message: `${c.name} is marked do not contact.` });
    if (c.optedOut && d.purpose === 'marketing') blocks.push({ code: 'opted_out', message: `${c.name} opted out of marketing.` });
    if (d.type === 'letter') { /* paper needs no channel permission */ }
    else if (status === 'no') blocks.push({ code: 'channel_refused', message: `${c.name} said no to ${channel === 'text' ? 'texts' : 'email'}.` });
    else if (status === 'unknown') {
      const issue = { code: 'permission_unknown', message: `You haven’t recorded permission to ${channel} ${c.name}.`, fix: 'Record when and how they agreed.' };
      (channel === 'text' || d.purpose === 'marketing' ? blocks : warnings).push(issue);
    }
  } else if (d.type === 'group_email') {
    if (!ctx.recipients) blocks.push({ code: 'no_recipients', message: 'Nobody in this group can get this email yet.', fix: 'It needs an email address and recorded permission.' });
    if (!s.mailAddress.trim()) blocks.push({ code: 'mail_address', message: 'Group emails need a mailing address at the bottom. An office address or PO box is fine.', fix: 'Add it in Settings.' });
  } else if (d.type === 'follow_up_text' || d.type === 'follow_up_email' || d.type === 'letter') {
    blocks.push({ code: 'no_contact', message: 'This draft isn’t linked to a person.' });
  }

  // Advertising
  if (ad || d.purpose === 'marketing') {
    if (!s.brokerName.trim()) blocks.push({ code: 'broker_missing', message: 'Your broker’s registered name isn’t entered yet.', fix: 'Copy it from your license record into Settings.' });
    else if (!s.brokerConfirmedAt) blocks.push({ code: 'broker_unconfirmed', message: `You haven’t confirmed that "${s.brokerName}" matches your license record.`, fix: 'Confirm it in Settings.' });
    if (!(s.licensedName || s.teamName).trim()) blocks.push({ code: 'license_name', message: 'Your name as licensed isn’t entered yet.', fix: 'Add it in Settings.' });
  }
  if (ad) {
    if (!p) blocks.push({ code: 'no_property', message: 'This ad isn’t linked to a property.' });
    else {
      const l = p.listing;
      if (l.otherBroker && !l.otherBrokerPermission) blocks.push({ code: 'other_broker', message: `${l.otherBroker} has this listing. You need their permission to advertise it.`, fix: 'Record the permission on the listing.' });
      if (l.status === 'withdrawn') blocks.push({ code: 'withdrawn', message: 'This listing is marked withdrawn.' });
      if (l.agreementEnd) {
        const over = daysBetween(l.agreementEnd, today);
        if (over > 10) blocks.push({ code: 'agreement_over', message: `The listing agreement ended ${over} days ago. It can’t be advertised more than 10 days after it ends.`, fix: 'Update the end date if it was extended.' });
        else if (over > 0) warnings.push({ code: 'agreement_ended', message: `The listing agreement has ended. Ads must stop by ${addDays(l.agreementEnd, 10)}.` });
        else if (over >= -7) warnings.push({ code: 'agreement_ending', message: `The listing agreement ends ${over === 0 ? 'today' : `in ${-over} day${over === -1 ? '' : 's'}`}.` });
      }
      if (l.closingDate && daysBetween(l.closingDate, today) >= 10 && !/\b(?:sold|closed)\b/i.test(text)) {
        blocks.push({ code: 'closed_status', message: 'This sale closed 10 or more days ago, so the ad must say so.', fix: 'Add "Sold" or "Closed".' });
      } else if (l.closingDate && l.closingDate <= today && !/\b(?:sold|closed)\b/i.test(text)) {
        warnings.push({ code: 'closed_soon', message: `This sale has closed. From ${addDays(l.closingDate, 10)}, ads must show its status.` });
      }
      const sig = signature(d.type, s, p);
      blocks.push(...checkFacts(d.body, p.facts, d.citations, d.confirmed, [p.address, p.city, p.zip, ...sig.split('\n')].filter(Boolean)));
    }
    if (d.type === 'mls') {
      const r = checkRemarks(d.body, s, p?.listing.otherBroker);
      blocks.push(...r.blocks); warnings.push(...r.warnings);
      if (s.mlsLimit && d.body.length > s.mlsLimit) blocks.push({ code: 'too_long', message: `${d.body.length} characters. Your MLS allows ${s.mlsLimit}.` });
      if (!s.mlsLimit) warnings.push({ code: 'mls_limit', message: `${d.body.length} characters. Your MLS limit isn’t set.`, fix: 'Add it in Settings.' });
      const names = s.brokerName && normal(d.body).includes(normal(s.brokerName));
      if (s.mlsBrokerInRemarks === 'unknown') warnings.push({ code: 'mls_broker_rule', message: 'I don’t know whether your MLS wants broker details in public remarks.', fix: 'Check the rule, then set it in Settings.' });
      if (s.mlsBrokerInRemarks === 'required' && !names) blocks.push({ code: 'mls_broker', message: 'Your MLS setting says the broker’s name must be in the remarks.' });
      if (s.mlsBrokerInRemarks === 'forbidden' && names) blocks.push({ code: 'mls_broker', message: 'Your MLS setting says broker details can’t be in the remarks.' });
    }
    if (d.type === 'caption' && fullText(d, signature('caption', s, p)).length > 2200) blocks.push({ code: 'too_long', message: 'Instagram captions stop at 2,200 characters.' });
    if (d.type === 'flyer') warnings.push({ code: 'type_size', message: 'On the finished flyer, set the broker’s name at least half as large as the biggest contact detail.' });
  }
  if (d.type === 'follow_up_text' && d.body.length > 320) warnings.push({ code: 'long_text', message: `${d.body.length} characters is long for a text.` });
  if ((d.type === 'follow_up_email' || d.type === 'buyer_email' || d.type === 'group_email') && !d.subject.trim()) blocks.push({ code: 'subject', message: 'The email needs a subject.' });
  if ((c && !ad && ctx.history !== undefined) || d.type === 'group_email') {
    const known = new Set((digits(ctx.history ?? '').match(/\d[\d,.]*\d|\d/g) ?? []).map(n => n.replace(/,/g, '')));
    // The model has made up a roof date before. A number she never gave stops approval until she says it's right.
    for (const n of new Set(`${d.subject}\n${d.body}`.match(NUMBER) ?? [])) {
      const value = digits(n).replace(/[$,%]/g, '');
      if (known.has(value) || d.confirmed.includes(n)) continue;
      blocks.push({ code: 'number', message: `"${n}" ${c ? `isn’t in your notes about ${c.name}` : 'is a number I can’t check'}.`, fix: 'Check it, or take it out.', quote: n, confirmable: true });
    }
  }

  // Fair housing. Code goes first; the model may add to this and never subtracts from it.
  const ignore = [p?.address, p?.city, s.brokerName, c?.name].filter((x): x is string => !!x);
  const fh = fairHousing(text, ignore);
  blocks.push(...fh.blocks); warnings.push(...fh.warnings);
  const reviewed = d.review?.hash === reviewHash(d);
  if (reviewed) for (const k of d.review!.concerns) {
    const q = k.quote.trim();
    if (!q || !text.includes(q) || blocks.some(b => b.code === 'fair_housing' && b.quote && (q.includes(b.quote) || b.quote.includes(q)))) continue;
    // Accessible features are facts about the building. HUD guidance allows them; small models often don't.
    if (ACCESS.test(q) && p?.facts.some(f => f.verified && ACCESS.test(`${f.label} ${f.value}`))) continue;
    blocks.push({ code: 'fair_housing', message: k.reason, fix: k.suggestion, quote: q });
  }
  const review = needsReview(d.type);
  if (review && !reviewed && d.body.trim()) blocks.push({ code: 'review_needed', message: 'The wording review hasn’t run on this version.', fix: 'Run the review.' });

  // One complaint per sentence is enough: a fair-housing problem outranks "can't match this to a fact".
  for (let i = blocks.length - 1; i >= 0; i--) if (blocks[i]!.code === 'untraced' && blocks.some(b => b.code === 'fair_housing' && b.quote && blocks[i]!.quote!.includes(b.quote))) blocks.splice(i, 1);

  const fair = blocks.some(b => b.code === 'fair_housing');
  return { blocks, warnings, summary: fair ? 'Fair-housing concerns to reword.' : review && !reviewed ? 'Wording review not run yet.' : 'No concerns found in the text reviewed.' };
}
