import { createHash } from 'node:crypto';

export const hashText = (...parts: string[]) => createHash('sha256').update(parts.map(p => p.trim()).join('\u0000')).digest('hex');
export const normal = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[‐-―]/g, '-').replace(/\s+/g, ' ').trim();

/** Splits into sentences and lines, keeping each piece exactly as it appears so it can be highlighted. */
export function sentences(text: string): string[] {
  return text.split(/\n+/)
    .flatMap(line => line.replace(/([.!?]["')\]]?)\s+(?=[A-Z0-9"'(])/g, '$1\u0001').split('\u0001'))
    .map(s => s.trim()).filter(s => /[a-z0-9]/i.test(s));
}

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
/** "Three-bedroom" -> "3-bedroom". "One" is only a number when something countable follows it. */
export function digits(s: string): string {
  return s.replace(new RegExp(`\\b(${NUMBER_WORDS.join('|')})\\b(?=([ -]\\w+)?)`, 'gi'), (w, _n, next: string | undefined) =>
    w.toLowerCase() === 'one' && !/^[ -](bed|bath|half|full|car|stor|acre|level|living|dining|garage)/i.test(next ?? '') ? w : String(NUMBER_WORDS.indexOf(w.toLowerCase())));
}
