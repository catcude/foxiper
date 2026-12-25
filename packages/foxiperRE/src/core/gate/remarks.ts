import type { Issue, Settings } from '../types.ts';
import { normal } from './text.ts';

/** What her MLS keeps out of public remarks, from the list she gave on 25 December 2026. Fair housing has its own file. */
const AGENT = String.raw`(?:buyer(?:[’']?s?[’']?)?|selling|cooperating|co-?op)[ -](?:agents?|brokers?|side)(?:[’']s?)?`;
const PAY = String.raw`(?:\d+(?:\.\d+)?\s?%|\d+(?:\.\d+)? percent|\$\s?\d[\d,]*|bonus(?:es)?|fees?|paid|pays?|incentives?|offered|concessions?)`;
const any = (...parts: string[]) => new RegExp(parts.join('|'), 'gi');

const RULES: { code: string; re: RegExp; message: string }[] = [
  { code: 'mls_commission', message: 'Commission offers can’t go in public remarks.', re: any(
    String.raw`(?<!real estate )\bcommissions?\b`, String.raw`\bcompensat(?:ion|ed|es?)\b`, String.raw`\bBAC\b`, String.raw`\bco-?op (?:fees?|\d)`,
    String.raw`\b(?:agent|broker|selling) bonus(?:es)?\b`, String.raw`\b${AGENT}[^.!?\n]{0,40}?${PAY}`, String.raw`${PAY}[^.!?\n]{0,40}?\b${AGENT}`) },
  { code: 'mls_contact', message: 'Contact details and links can’t go in public remarks.', re: any(
    String.raw`(?:\+?1[ .-]?)?(?:\(\d{3}\) ?|\b\d{3}[ .-]?)\d{3}[ .-]?\d{4}\b`, String.raw`\b\d{3}[.-]\d{4}\b`, String.raw`[\w.+-]+@[\w-]+\.[\w.]+`, String.raw`(?<!\w)@[a-z]\w{2,}`,
    String.raw`\bhttps?:\/\/\S+`, String.raw`\bwww\.\S+`, String.raw`\b[a-z0-9-]+\.(?:com|net|org|info|homes?|house|realty|realestate|io|co|us|tv|ly|me)\b(?:\/\S*)?`) },
  { code: 'mls_call', message: 'Public remarks can’t ask people to contact you.', re: any(
    String.raw`\b(?:call|text|email|e-mail|contact|message|dm|phone|reach out to|ask)(?: or (?:call|text|email))? (?:me|us|today|now|for|to|the (?:listing )?(?:agent|office|broker)|(?:listing )?(?:agent|office|broker)|your agent)\b`,
    String.raw`\b(?:schedule|book|arrange) (?:a|your|an?) (?:private )?(?:showing|tour|visit|appointment)\b`, String.raw`\blisting (?:agent|office|broker)\b`) },
  { code: 'mls_access', message: 'Showing, access and security details belong in the MLS’s own fields.', re: any(
    String.raw`\b(?:lock ?box(?:es)?|supra|sentrilock|showingtime)\b`, String.raw`\b(?:gate|door|garage|alarm|entry|access|security|keypad)(?: \w+)? codes?\b`, String.raw`\bcode(?: is|:)? ?#?\d{3,}`,
    String.raw`\b(?:currently |now )?(?:vacant|unoccupied|(?:tenant|owner|seller)[ -]occupied|occupied by)\b`, String.raw`\b(?:tenants?|owners?|sellers?) (?:is|are|will be) (?:home|away|out of town|in place)\b`,
    String.raw`\bby appointment\b`, String.raw`\bappointment only\b`, String.raw`\b\d+[ -]hours?(?:[’'])? notice\b`, String.raw`\bshowings?\b`, String.raw`\bkeys? (?:is |are )?(?:under|at the)\b`) },
  { code: 'mls_open_house', message: 'Open house times belong in the MLS’s open house field.', re: any(String.raw`\bopen houses?\b`) },
];
const CONCESSION = any(String.raw`\b(?:concessions?|seller(?:[’']s)? (?:contributions?|credits?)|seller (?:will|to|may) (?:contribute|pay|credit)|closing cost (?:credit|help|assistance))\b`);
const find = (re: RegExp, text: string) => [...new Set([...text.matchAll(re)].map(m => m[0].trim()))];

export function checkRemarks(text: string, s?: Settings, otherBroker?: string | null): { blocks: Issue[]; warnings: Issue[] } {
  const blocks: Issue[] = RULES.flatMap(r => find(r.re, text).map(quote => ({ code: r.code, message: r.message, fix: 'Take it out.', quote })));
  const body = ` ${normal(text)} `;
  // One-word names are skipped: an agent called Rose shouldn't lose her rose garden.
  for (const name of new Set([s?.licensedName, s?.agentName, s?.teamName].map(n => n?.trim() ?? ''))) {
    if (name.includes(' ') && body.includes(normal(name))) blocks.push({ code: 'mls_name', message: `Agent and team names can’t go in public remarks.`, fix: 'Take it out.', quote: name });
  }
  if (otherBroker?.trim() && body.includes(normal(otherBroker))) blocks.push({ code: 'mls_name', message: 'Brokerage names can’t go in public remarks.', fix: 'Take it out.', quote: otherBroker });
  const warnings = blocks.some(b => b.code === 'mls_commission') ? [] : find(CONCESSION, text).map(quote => ({ code: 'mls_concession', message: 'Seller contributions belong in the MLS’s own field. In remarks they can’t be tied to paying a buyer’s agent.', quote }));
  return { blocks, warnings };
}
