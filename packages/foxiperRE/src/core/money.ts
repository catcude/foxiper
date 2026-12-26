import { UserError } from './types.ts';

/** Offer math, in whole cents. A cost she hasn't entered is unknown, never zero. */
export type OfferSide = 'buyer' | 'seller';
export interface CostRow { key: string; label: string; percent?: boolean; credit?: boolean }
export const COSTS: Record<OfferSide, CostRow[]> = {
  seller: [
    { key: 'credit', label: 'Seller credit to the buyer', percent: true }, { key: 'listing', label: 'Listing agent’s fee', percent: true }, { key: 'agent', label: 'Buyer’s agent fee, if the seller pays it', percent: true },
    { key: 'title', label: 'Title policy' }, { key: 'closing', label: 'Closing and escrow fees' }, { key: 'taxes', label: 'Property tax share' }, { key: 'repairs', label: 'Agreed repairs' }, { key: 'other', label: 'Other costs' },
  ],
  buyer: [
    { key: 'down', label: 'Down payment', percent: true }, { key: 'closing', label: 'Closing costs', percent: true }, { key: 'prepaid', label: 'Prepaid taxes and insurance' }, { key: 'inspections', label: 'Inspections and appraisal' },
    { key: 'agent', label: 'Your fee, if the buyer pays it', percent: true }, { key: 'other', label: 'Other costs' }, { key: 'credit', label: 'Seller credit', percent: true, credit: true },
  ],
};

/** "$425,000", "425k" or, where it makes sense, "3%". Blank is null. Anything else is an error, not a guess. */
export function parseMoney(text: string, percent = false): { cents: number } | { pct: number } | null {
  const s = text.trim().toLowerCase().replace(/[$\s]/g, '');
  if (!s) return null;
  let m = /^(\d{1,3}(?:\.\d{1,4})?)%$/.exec(s);
  if (m && percent && +m[1]! <= 100) return { pct: +m[1]! };
  m = /^(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?(k?)$/.exec(s);
  const cents = m ? Math.round(+`${m[1]!.replace(/,/g, '')}${m[2] ?? ''}` * (m[3] ? 1000 : 1) * 100) : NaN;
  if (!Number.isSafeInteger(cents) || cents > 1e12) throw new UserError(`"${text.trim()}" isn’t an amount I can use. Try ${percent ? '$5,000 or 3%' : '$5,000'}.`);
  return { cents };
}
export const dollars = (cents: number) => `${cents < 0 ? '-' : ''}$${(Math.abs(cents) / 100).toLocaleString('en-US', cents % 100 ? { minimumFractionDigits: 2 } : { maximumFractionDigits: 0 })}`;

/** How an amount is kept and shown: "$5,000" or "3%". */
export function tidyMoney(text: string, percent = false): string { const v = parseMoney(text, percent); return !v ? '' : 'pct' in v ? `${v.pct}%` : dollars(v.cents); }

export interface OfferMath { price: string | null; rows: { key: string; label: string; amount: string | null }[]; total: string | null; totalCents: number | null; unknown: string[] }
/** Seller: price less every known cost. Buyer: the cash the known costs add up to. Unknown rows are named, not assumed. */
export function offerMath(side: OfferSide, price: string, costs: Record<string, string>): OfferMath {
  const p = parseMoney(price), base = p && 'cents' in p ? p.cents : null, unknown: string[] = [];
  let sum = 0, known = 0;
  const rows = COSTS[side].map(c => {
    const v = parseMoney(costs[c.key] ?? '', c.percent), cents = !v ? null : 'cents' in v ? v.cents : base === null ? null : Math.round((base * v.pct) / 100);
    if (cents === null) unknown.push(c.label); else { known++; sum += c.credit ? -cents : cents; }
    return { key: c.key, label: c.label, amount: cents === null ? null : dollars(cents) };
  });
  const totalCents = side === 'seller' ? (base === null ? null : base - sum) : known ? sum : null;
  return { price: base === null ? null : dollars(base), rows, totalCents, total: totalCents === null ? null : dollars(totalCents), unknown };
}
