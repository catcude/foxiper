import { contractDate, type Counting } from './dates.ts';
import { scanSensitive } from './gate/sensitive.ts';

/**
 * Finds every date and day count in a contract, in code. The model is only asked which of them are deadlines,
 * so it can't invent a date, a page or a clause, and whatever it passes over is still shown to her.
 */
export interface Passage {
  page: number; clause: string;
  /** The date or count itself, exactly as written, and where it starts in the clause. */
  words: string; at: number;
  rule: Counting; date: string | null; days: number | null; direction: 'after' | 'before'; trigger: string; time: string; caution: string;
  /** Two dates every contract turns on are recognised without the model. */
  known: 'effective' | 'closing' | null;
}
export const LEFT_OUT = '[left out]';
const STAMP = /\b(?:docusign|authentisign|dotloop)[^\n]{0,24}?(?:envelope )?(?:id|verified)?\s*:?\s*[0-9a-f]{6,}[0-9a-f-]*/gi;
const MARITAL = /\b(?:an? )?(?:un)?married (?:man|woman|person|couple|individuals?)\b|\ba single (?:man|woman|person|individual)\b|\bhusband and wife\b|\bwife and husband\b|\b(?:and|,) (?:his |her )?(?:wife|husband|spouse)\b|\bdomestic partners?\b/gi;

/** Takes out what the app must never keep, before the model or the database sees a page. */
export function cleanPage(raw: string): string {
  let t = raw.replace(STAMP, ' ');
  // "The option period is 10." reads like an age to the note rules, so a bare number stays unless it says years old.
  const hits = scanSensitive(t).filter(h => h.what !== 'age' || /old|y\/?o|elderly|0s|ties/i.test(h.quote)).reverse();
  for (const h of hits) t = `${t.slice(0, h.index)}${LEFT_OUT}${t.slice(h.index + h.quote.length)}`;
  return t.replace(/\s+/g, ' ').replace(MARITAL, m => (/^and /i.test(m) ? `and ${LEFT_OUT}` : LEFT_OUT)).trim();
}

/** Why a page can't be trusted, or null. A page with next to no words is most likely a scan. */
export function pageProblem(raw: string): string | null {
  const t = raw.replace(STAMP, ' '), solid = t.replace(/[\s_.]/g, ''), letters = (t.match(/\p{L}/gu) ?? []).length;
  if (letters < 120) return 'It has little or no text I can read. It may be a scan or a picture.';
  if ((solid.match(/[\uFFFD\uE000-\uF8FF\u0000-\u0008]/g) ?? []).length > solid.length * 0.08 || letters < solid.length * 0.45) return 'The text comes out scrambled.';
  return null;
}

const SMALL = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const WORD = `(?:${TENS.join('|')})(?:[- ](?:${SMALL.slice(1, 10).join('|')}))?|${[...SMALL].reverse().join('|')}`;
function wordNumber(w: string): number {
  if (/^\d+$/.test(w)) return +w;
  const [a, b] = w.toLowerCase().split(/[- ]/), t = TENS.indexOf(a!);
  return t < 0 ? SMALL.indexOf(a!) : (t + 2) * 10 + (b ? SMALL.indexOf(b) : 0);
}
const MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?|JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER)';
const YEAR = '20 ?\\d{2}(?!\\d)';
const DATES = new RegExp([
  `\\b${MONTH}\\.? \\d{1,2}(?:st|nd|rd|th)?\\b(?!\\d)(?:\\s?,?\\s?${YEAR})?`, `\\b\\d{1,2}(?:st|nd|rd|th)? day of ${MONTH}\\b(?:\\s?,?\\s?${YEAR})?`,
  `\\b\\d{1,2} ${MONTH},? ${YEAR}`, '\\b\\d{1,2}/\\d{1,2}/(?:\\d{4}|\\d{2})\\b', '\\b\\d{1,2}-\\d{1,2}-20\\d{2}\\b', '\\b20\\d{2}-\\d{2}-\\d{2}\\b',
].join('|'), 'g');
const COUNTS = new RegExp(`\\b(\\d{1,3}|${WORD})(?:\\s*\\(\\s*(\\d{1,3})\\s*\\))?[ -]*(?:full |consecutive )?(business|calendar|working)?[ -]*(hour|day|week|month)s?\\b(?!\\s+of\\s+${MONTH})`, 'gi');
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth'];
/** "The tenth day after" is the same count as "ten days after". */
const NTH = new RegExp(`\\b(\\d{1,3}(?=st|nd|rd|th)|${ORDINALS.join('|')}|twentieth|thirtieth)(?:st|nd|rd|th)?(?:\\s*\\(\\s*(\\d{1,3})(?:st|nd|rd|th)?\\s*\\))? (business |calendar |working )?day\\b(?=\\s+(?:after|before|following|from|prior))`, 'gi');
const BLANK_COUNT = /\b(?:within|for|than|least)\s+(?:_[_ ]*)?(?:\(\s*_*\s*\)\s*)?(?:(?:business|calendar|working) )?(?:days|hours)\b/gi;
const BLANK_DATE = /\b(?:on or before|no later than|not later than|until|by|on)\s+(?:_[_ ]*)?,?\s*(?:_[_ ]*)?20\s?_*(?=\s*(?:[,.;(]|or\b|$))|\bthe\s+(?:_[_ ]*)?day of[\s_,]*20\s?_*(?=\s*[(.,]|\s*$)/gi;
const ABBR = /(?:\b(?:a\.m|p\.m|no|st|inc|ltd|co|jr|sr|dr|mr|mrs|ms|etc|ave|rd|ln|tx))$/i;

function clauses(t: string): [number, number][] {
  const cuts = [0];
  for (const m of t.matchAll(/[.;]["”)]?\s+(?=["“(]?[A-Z0-9(])|\s(?=(?:\([A-Za-z0-9]{1,3}\)|[A-Z]\.|\d{1,2}\.)\s+["“]?[A-Z])/g)) {
    if (/^[.;]/.test(m[0]) && ABBR.test(t.slice(Math.max(0, m.index - 6), m.index))) continue;
    cuts.push(m.index + m[0].length);
  }
  return cuts.map((s, i) => [s, cuts[i + 1] ?? t.length]);
}
const LONGEST = 460;

export function findPassages(pages: string[]): Passage[] {
  const out: Passage[] = [], seen = new Set<string>();
  pages.forEach((t, n) => {
    const spans = clauses(t);
    const add = (index: number, words: string, rest: Pick<Passage, 'rule' | 'date' | 'days' | 'caution'>) => {
      // Page headers repeat. The same words in the same setting are listed once.
      const key = `${words}|${rest.rule === 'fixed' ? t.slice(Math.max(0, index - 20), index) : t.slice(Math.max(0, index - 40), index + words.length + 60)}`.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      let [from, to] = spans.findLast(([s]) => s <= index)!;
      if (index + words.length > to) to = index + words.length;
      if (to - from > LONGEST) {
        const a = Math.max(from, index - 220), b = Math.min(to, index + words.length + 220);
        from = a === from ? a : t.indexOf(' ', a) + 1; to = b === to ? b : t.lastIndexOf(' ', b);
      }
      const lead = /^\s*/.exec(t.slice(from, to))![0].length, clause = t.slice(from + lead, to).trimEnd(), at = index - from - lead;
      const after = clause.slice(at + words.length), link = /^["”)\s]*(?:\w+\s+){0,3}?(after|from|following|before|prior to|of)\s+(?:the\s+)?(?:date (?:the |that |of )?)?([^,.;()]{3,70})/i.exec(rest.rule === 'fixed' ? '' : after);
      const time = /\b\d{1,2}(?::\d{2})?\s?[ap]\.?m\b\.?/i.exec(clause)?.[0] ?? '';
      const signed = /\(\s*(?:the )?["“]?effective date["”]?\s*\)|\bexecuted (?:the|on|this)\b|\beffective date (?:is|of this contract is|:)/i.test(clause);
      const closing = /\bclosing\b[^.;]{0,70}?\b(?:on or before|by|on|to|no later than|date[: ])|\bclose(?:s|d)? (?:on|by) /i.test(clause.slice(0, at + 4));
      out.push({
        page: n + 1, clause, words, at, ...rest, time,
        // Two dates in one clause, and only she can say which one rules.
        caution: [rest.caution, /\bwhichever\b|\b(?:earlier|later) of\b/i.test(clause) ? 'This clause weighs one date against another, so a different one may be the one that counts. Read it all.' : ''].filter(Boolean).join(' '),
        direction: /before|prior/i.test(link?.[1] ?? '') ? 'before' : 'after', trigger: link?.[2]?.trim() ?? '',
        known: rest.rule !== 'fixed' ? null : signed ? 'effective' : closing ? 'closing' : null,
      });
    };
    for (const m of t.matchAll(DATES)) {
      const date = contractDate(m[0].replace(/\s?,\s?/g, ', '));
      add(m.index, m[0].trim(), { rule: 'fixed', date, days: null, caution: date ? '' : 'The contract doesn’t give a full date here, so I left it blank.' });
    }
    for (const m of t.matchAll(BLANK_DATE)) add(m.index, m[0].trim(), { rule: 'fixed', date: null, days: null, caution: 'This date is blank in the contract.' });
    for (const m of t.matchAll(COUNTS)) {
      const unit = m[4]!.toLowerCase(), written = wordNumber(m[1]!), figure = m[2] ? +m[2] : written;
      const odd = written !== figure ? `The contract says both "${m[1]}" and "${m[2]}". Ask which is right.` : unit === 'hour' ? 'This is counted in hours. Work out the day yourself.' : unit === 'month' ? 'This is counted in months. Work out the day yourself.' : '';
      add(m.index, m[0].trim(), { rule: /business|working/i.test(m[3] ?? '') ? 'business' : 'calendar', date: null, days: odd ? null : figure * (unit === 'week' ? 7 : 1), caution: odd });
    }
    for (const m of t.matchAll(NTH)) {
      const w = m[1]!.toLowerCase(), n = /^\d/.test(w) ? +w : w === 'twentieth' ? 20 : w === 'thirtieth' ? 30 : ORDINALS.indexOf(w) + 1, odd = m[2] && +m[2] !== n ? `The contract says both "${m[1]}" and "${m[2]}". Ask which is right.` : '';
      add(m.index, m[0].trim(), { rule: /business|working/i.test(m[3] ?? '') ? 'business' : 'calendar', date: null, days: odd ? null : n, caution: odd });
    }
    for (const m of t.matchAll(BLANK_COUNT)) add(m.index, m[0].trim(), { rule: /business|working/i.test(m[0]) ? 'business' : 'calendar', date: null, days: null, caution: 'The number is blank in the contract.' });
  });
  return out.sort((a, b) => a.page - b.page);
}

/** Where the contract itself says what happens on a weekend or holiday. Shown to her; the app doesn't apply it by itself. */
export function weekendClauses(pages: string[]): { page: number; clause: string }[] {
  return pages.flatMap((t, n) => clauses(t).map(([s, e]) => t.slice(s, e).trim()).filter(c => /saturday,? (?:or )?(?:a )?sunday/i.test(c)).map(clause => ({ page: n + 1, clause: clause.slice(0, 600) }))).slice(0, 4);
}

export interface FoundParty { role: 'buyer' | 'seller'; name: string; page: number; clause: string }
export const tidyName = (s: string) => s.split(LEFT_OUT).join(' ').replace(/[_"“”]+/g, ' ').replace(/\s+/g, ' ').replace(/\s+,/g, ',').replace(/(?:,\s*)+,/g, ',').replace(/\band\s*,\s*/gi, 'and ').replace(/^(?:[\s,]|and\b)+|(?:[\s,]|\band)+$/gi, '').trim();
/** The usual sentence that names both sides. Anything else is left to the model, and checked against the page. */
export function findParties(pages: string[]): FoundParty[] {
  for (const [n, t] of pages.entries()) {
    const m = /\bparties to this (?:contract|agreement) are\s+(.{2,160}?)\s*\(\s*["“]?(seller|buyer)["”]?\s*\)\s*(?:,?\s*and)\s+(.{2,160}?)\s*\(\s*["“]?(seller|buyer)["”]?\s*\)/i.exec(t);
    if (!m) continue;
    return [[m[1]!, m[2]!], [m[3]!, m[4]!]].map(([name, role]) => ({ role: role!.toLowerCase() as 'buyer' | 'seller', name: tidyName(name!), page: n + 1, clause: m[0] })).filter(p => /\p{L}{2}/u.test(p.name));
  }
  return [];
}
export const findAddress = (pages: string[]): string => {
  for (const t of pages.slice(0, 3)) { const m = /\bknown as\s+([^()]{6,120}?)\s*\(\s*address/i.exec(t); if (m && /\d/.test(m[1]!)) return tidyName(m[1]!); }
  return '';
};
