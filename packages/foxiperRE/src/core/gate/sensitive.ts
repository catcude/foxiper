/**
 * Things that must never be stored about a person. Runs on every note, summary and contact field before it is saved.
 * It looks for statements about people, so "family room" and "age of the roof" pass.
 */
const WHO = String.raw`(?:they|she|he|them|her|him|client|clients|buyer|buyers|seller|sellers|wife|husband|couple|[A-Z][a-z]+)`;
const RULES: { what: string; re: RegExp }[] = [
  { what: 'a Social Security number', re: /\b\d{3}-\d{2}-\d{4}\b/g },
  { what: 'a Social Security number', re: /\b(?:ssn|social security)\b[^.!?\n]*/gi },
  { what: 'bank details', re: /\b(?:account|acct|routing|card|iban)(?: number| no\.?| #)?\s*(?:is|:|#)?\s*\d[\d -]{5,}\d\b/gi },
  { what: 'family makeup', re: /\b(?:(?:has|have|had|with|her|his|their|got|expecting|raising|and)\s+)(?:an?\s+|the\s+)?(?:\d+|one|two|three|four|five|six|young|small|little|new|teenage|grown|adult|older|another|\s)*\s*(?:kids?|child(?:ren)?|bab(?:y|ies)|toddlers?|sons?|daughters?|twins|teenagers?|newborn)\b/gi },
  { what: 'family makeup', re: /\b(?:pregnant|single (?:mom|mother|dad|father|parent)|newly married|newlyweds?|getting (?:married|divorced)|divorc(?:e|ed|ing)|widow(?:er|ed)?|separated from (?:her|his))\b/gi },
  { what: 'family makeup', re: /\b(?:kids|children|sons?|daughters?) (?:is|are|go|goes|just|start|started|will|need|needs)\b[^.!?\n]*/gi },
  { what: 'religion', re: new RegExp(String.raw`\b(?:is|are|they'?re|she'?s|he'?s|a|devout|practicing|both)\s+(?:very\s+)?(?:christians?|catholics?|jewish|jews?|muslims?|hindus?|mormons?|baptists?|buddhists?|religious|atheists?)\b`, 'gi') },
  { what: 'religion', re: /\b(?:jewish|muslims?|hindus?|mormons?|buddhists?|catholics?)\b/gi },
  { what: 'religion', re: /\b(?:their|her|his) (?:church|synagogue|mosque|temple|faith|religion)\b/gi },
  { what: 'race or national origin', re: /\b(?:is|are|they'?re|she'?s|he'?s|an?|nice|young|older)\s+(?:african[- ]american|black|white|hispanic|latin[oax]|asian|mexican|indian|chinese|korean|vietnamese|arab|middle eastern|native american|caucasian)(?:\s+(?:couple|family|man|woman|guy|lady|buyers?|sellers?|people))?\b(?!\s+(?:cabinets?|granite|countertops?|tile|walls?|kitchen|trim|brick|marble|oak|stone|quartz|paint|siding|appliances?|fence|door|doors|roof|floors?))/gi },
  { what: 'race or national origin', re: /\b(?:immigrat(?:ed|ion status)|undocumented|green card|visa status|originally from (?:mexico|india|china|korea|vietnam|nigeria|another country))\b/gi },
  { what: 'health or disability', re: /\b(?:cancer|diabet(?:es|ic)|dementia|alzheimer'?s|chemo(?:therapy)?|disabled|disability|uses a (?:wheelchair|walker|cane)|in a wheelchair|autis(?:m|tic)|depress(?:ed|ion)|surgery|stroke|heart attack|parkinson'?s|blind|deaf|terminally ill|medical (?:issue|condition|problem)s?)\b/gi },
  { what: 'age', re: /(?<!\b(?:house|home|roof|property|building|place|condo|unit|hvac|furnace|heater|it|kitchen|fence|deck|foundation|lot|ac)\s)\b(?:is|are|she'?s|he'?s|they'?re|turning|turned|aged?)\s+(?:about\s+|around\s+|almost\s+|nearly\s+)?\d{2}(?:\s+years?\s+old|\s*y\/?o|(?=\s*(?:[.,;!?]|$|and\b)))(?!\s*(?:%|k\b|days?|minutes?))/gi },
  { what: 'age', re: new RegExp(String.raw`\b${WHO}\s+(?:is|are)\s+(?:elderly|in (?:his|her|their) (?:late |early |mid[- ]?)?(?:[2-9]0s|twenties|thirties|forties|fifties|sixties|seventies|eighties))\b`, 'g') },
  { what: 'age', re: /\b(?:elderly (?:couple|man|woman|buyer|seller|client|parents?))\b/gi },
];

export interface Sensitive { what: string; quote: string; index: number }
export function scanSensitive(text: string): Sensitive[] {
  const out: Sensitive[] = [];
  const t = text.replace(/[’‘]/g, "'");
  for (const r of RULES) for (const m of t.matchAll(r.re)) {
    const quote = text.slice(m.index, m.index + m[0].length).trim();
    if (!out.some(o => m.index < o.index + o.quote.length && o.index < m.index + m[0].length)) out.push({ what: r.what, quote, index: m.index });
  }
  return out.sort((a, b) => a.index - b.index);
}

/** Drops the whole clause around each hit: half a sentence about someone's health still says it. */
export function removeSensitive(text: string): { text: string; removed: string[] } {
  if (!scanSensitive(text).length) return { text, removed: [] };
  const removed: string[] = [];
  const kept = text.split(/((?<=[.!?;])\s+|\n+|,\s+)/).filter(part => {
    const hits = scanSensitive(part);
    for (const h of hits) if (!removed.includes(h.what)) removed.push(h.what);
    return !hits.length;
  }).join('').replace(/^[\s,;]+|[\s,;]+$/g, '').replace(/(?:,\s*){2,}/g, ', ');
  // A phrase that spanned two clauses can survive the split; take the exact match out as well.
  let rest = kept;
  for (let hits = scanSensitive(rest); hits.length; hits = scanSensitive(rest)) {
    const h = hits[0]!;
    if (!removed.includes(h.what)) removed.push(h.what);
    rest = (rest.slice(0, h.index) + rest.slice(h.index + h.quote.length)).replace(/\s{2,}/g, ' ').trim();
  }
  return { text: rest, removed };
}
