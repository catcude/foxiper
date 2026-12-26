/** Date math lives here and only here. Dates are local calendar days, written YYYY-MM-DD. */
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const SMALL: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10, couple: 2 };

export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function parseDay(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return null;
  const d = new Date(+m[1]!, +m[2]! - 1, +m[3]!);
  return d.getMonth() === +m[2]! - 1 && d.getDate() === +m[3]! ? d : null;
}
export const isDay = (s: unknown): s is string => typeof s === 'string' && s.length === 10 && parseDay(s) !== null;

export function addDays(day: string, n: number): string {
  const d = parseDay(day)!;
  d.setDate(d.getDate() + n);
  return isoDay(d);
}
/** Whole calendar days from a to b. Uses UTC so a clock change never makes a day 23 hours long. */
export function daysBetween(a: string, b: string): number {
  const u = (s: string) => { const d = parseDay(s)!; return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
  return Math.round((u(b) - u(a)) / 86_400_000);
}

/** Turns "Friday", "in two weeks" or "Jan 5" into a date. Returns null rather than guessing. */
export function resolvePhrase(phrase: string, today: string): string | null {
  const s = phrase.toLowerCase().replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/\b(?:tmrw|tmr|tmw|tmrow|tomorow|tommorow|tommorrow|tomm?)\b/g, 'tomorrow').replace(/\b(?:2nite|tonite)\b/g, 'tonight');
  const now = parseDay(today)!;
  if (/\b(day after tomorrow)\b/.test(s)) return addDays(today, 2);
  if (/\b(tomorrow)\b/.test(s)) return addDays(today, 1);
  if (/\b(today|tonight|this (morning|afternoon|evening)|end of (the )?day|eod)\b/.test(s)) return today;
  if (/\b(end of (the )?week)\b/.test(s)) return addDays(today, (5 - now.getDay() + 7) % 7);
  if (/\b(end of (the )?month)\b/.test(s)) return isoDay(new Date(now.getFullYear(), now.getMonth() + 1, 0));

  let m = /\b(?:in|within) (?:a )?(\d+|a|an|one|two|three|four|five|six|seven|ten|couple)(?: of)? (day|week|month)s?\b/.exec(s);
  if (m) {
    const n = SMALL[m[1]!] ?? +m[1]!;
    if (m[2] !== 'month') return addDays(today, n * (m[2] === 'week' ? 7 : 1));
    const d = new Date(now.getFullYear(), now.getMonth() + n, 1);
    d.setDate(Math.min(now.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    return isoDay(d);
  }
  m = new RegExp(`\\bend of (${MONTHS.map(x => `${x.slice(0, 3)}(?:${x.slice(3)})?`).join('|')}|sept)\\b`).exec(s);
  if (m) {
    const month = MONTHS.findIndex(x => x.startsWith(m![1]!.slice(0, 3)));
    return isoDay(new Date(now.getFullYear() + (month < now.getMonth() ? 1 : 0), month + 1, 0));
  }
  const iso = /\b\d{4}-\d{2}-\d{2}\b/.exec(s);
  if (iso) return isDay(iso[0]) ? iso[0] : null;

  const dated = (month: number, day: number, year?: number) => {
    const make = (y: number) => { const d = new Date(y, month, day); return d.getMonth() === month && d.getDate() === day ? isoDay(d) : null; };
    if (year) return make(year < 100 ? 2000 + year : year);
    const d = make(now.getFullYear());
    return d && d < today ? make(now.getFullYear() + 1) : d;
  };
  m = new RegExp(`\\b(${MONTHS.map(x => `${x.slice(0, 3)}(?:${x.slice(3)})?`).join('|')}|sept) (\\d{1,2})(?:st|nd|rd|th)?(?: (\\d{4}))?\\b`).exec(s);
  if (m) return dated(MONTHS.findIndex(x => x.startsWith(m![1]!.slice(0, 3))), +m[2]!, m[3] ? +m[3] : undefined);
  m = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(s);
  if (m) return dated(+m[1]! - 1, +m[2]!, m[3] ? +m[3] : undefined);
  m = /\bthe (\d{1,2})(?:st|nd|rd|th)\b/.exec(s);
  if (m) {
    for (let k = 0; k < 3; k++) {
      const d = new Date(now.getFullYear(), now.getMonth() + k, +m[1]!);
      if (d.getDate() === +m[1]! && isoDay(d) >= today) return isoDay(d);
    }
    return null;
  }
  m = /\b(next )?(sun|mon|tue|wed|thu|fri|sat)(?:s|r|rs|sday|nesday|rsday|urday|day)?\b/.exec(s);
  if (m) {
    const target = DAYS.findIndex(d => d.startsWith(m![2]!));
    let ahead = (target - now.getDay() + 7) % 7 || 7;
    // "Next Friday" said on a Monday means the Friday of next week, not four days off.
    if (m[1] && ahead + now.getDay() <= 6) ahead += 7;
    return addDays(today, ahead);
  }
  if (/\bnext week\b/.test(s)) return addDays(today, (8 - now.getDay()) % 7 || 7);
  return null;
}

export type Counting = 'fixed' | 'calendar' | 'business';
const weekend = (day: string) => { const n = parseDay(day)!.getDay(); return n === 0 || n === 6; };
export const weekday = (day: string) => { const w = DAYS[parseDay(day)!.getDay()]!; return w[0]!.toUpperCase() + w.slice(1); };
export const isWeekend = weekend;
/**
 * The day after the trigger is day 1. `skip` holds holidays she entered; the app doesn't know any by itself.
 * Moving off a weekend only makes sense going forward, so it is ignored for "days before".
 */
export function countDays(trigger: string, days: number, o: { direction: 'after' | 'before'; rule: Counting; moveWeekend: boolean; skip: string[] }): string {
  const off = (d: string) => weekend(d) || o.skip.includes(d), step = o.direction === 'before' ? -1 : 1;
  let d = trigger;
  if (o.rule === 'business') for (let left = days; left > 0;) { d = addDays(d, step); if (!off(d)) left--; }
  else d = addDays(trigger, step * days);
  if (o.moveWeekend && step === 1) while (off(d)) d = addDays(d, 1);
  return d;
}
/** A date as a contract writes it. No year, no date: a year is never assumed. */
export function contractDate(words: string): string | null {
  const s = words.toLowerCase().replace(/\s+/g, ' ').trim(), names = MONTHS.map(x => `${x.slice(0, 3)}(?:${x.slice(3)})?`).join('|');
  const make = (y: string, month: number, day: string) => {
    const digits = y.replace(/\s/g, ''), d = `${digits.length === 2 ? `20${digits}` : digits}-${String(month).padStart(2, '0')}-${day.padStart(2, '0')}`;
    return isDay(d) ? d : null;
  };
  const month = (x: string) => MONTHS.findIndex(n => n.startsWith(x.slice(0, 3))) + 1;
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return make(m[1]!, +m[2]!, m[3]!);
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})$/.exec(s);
  if (m) return make(m[3]!, +m[1]!, m[2]!);
  m = new RegExp(`^(${names}|sept)\\.? (\\d{1,2})(?:st|nd|rd|th)?[, ]+(\\d{2} ?\\d{2})$`).exec(s);
  if (m) return make(m[3]!, month(m[1]!), m[2]!);
  m = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)? (?:day of )?(${names}|sept)[, ]+(\\d{2} ?\\d{2})$`).exec(s);
  return m ? make(m[3]!, month(m[2]!), m[1]!) : null;
}
