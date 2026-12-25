import type { Citation, Fact, Issue } from '../types.ts';
import { digits, normal, sentences } from './text.ts';

/** Each row is one feature and the ways people write it. A sentence using any of them needs a verified fact that does too. */
const FEATURES: [string, string][] = [
  ['pool', 'pools?|swimming'], ['hot tub or spa', 'hot tubs?|spas?|jacuzzi'], ['garage', 'garages?'], ['carport', 'carports?'],
  ['fireplace', 'fireplaces?|hearth'], ['wood floors', 'hardwoods?|wood floors?|oak floors?|plank floors?'], ['granite', 'granite'], ['quartz', 'quartz'],
  ['marble', 'marble'], ['stainless appliances', 'stainless'], ['tile', 'tiled?|travertine'], ['updates', 'renovat\\w+|remodel\\w+|updated?|updates|upgrad\\w+|refreshed|redone|turn-?key|move-in ready|brand[- ]new|newer|newly'],
  ['roof', 'roof(?:ing|s)?'], ['heating and cooling', 'hvac|furnace|air condition\\w+|a\\/c'], ['deck', 'decks?|decking'], ['patio', 'patios?'], ['porch', 'porch(?:es)?|veranda'],
  ['fence', 'fenced?|fences|fencing'], ['views', 'views?|vistas?|overlook\\w*'], ['water', 'waterfront|lakefront|lake|creek|river|pond'], ['basement', 'basements?|cellar'],
  ['attic', 'attics?'], ['loft', 'lofts?'], ['office', 'office|study|den'], ['kitchen island', 'island'], ['pantry', 'pantry|pantries'], ['solar', 'solar'],
  ['irrigation', 'sprinklers?|irrigation'], ['gate', 'gated'], ['HOA', 'hoa'], ['schools', 'schools?|isd|school district'], ['walk-in closet', 'walk-in'],
  ['ceilings', 'vaulted|high ceilings?|cathedral ceilings?|tray ceilings?|soaring'], ['skylight', 'skylights?'], ['guest space', 'guest (?:house|suite|quarters)|casita'],
  ['step-free access', 'step-free|no-step|zero-step|stair-free'], ['ramp', 'ramps?'], ['elevator', 'elevators?'], ['wide doorways', 'wide(?:ned)? (?:doorways?|halls?|hallways?)'],
  ['roll-in shower', 'roll-in'], ['single story', 'single[- ]stor(?:y|ey)|1[- ]stor(?:y|ey)|single[- ]level|ranch-style'], ['energy features', 'energy[- ]efficient|double-pane|low-e'], ['smart home', 'smart (?:home|thermostat|lock)s?'],
  ['gas cooking', 'gas (?:range|cooktop|stove)'], ['laundry', 'washer|dryer|laundry|utility room'], ['open plan', 'open[- ](?:concept|plan|floor ?plan|layout)'], ['corner lot', 'corner lot|cul-de-sac'],
  ['large lot', 'oversized lot|large lot|acreage'], ['trees', 'mature trees|oak trees?|shade trees?|pecans?'], ['landscaping', 'landscap\\w+|xeriscap\\w+|gardens?'], ['yard', '(?:back|front|side)?yards?'],
  ['nearby places', 'downtown|shopping|restaurants?|parks?|trails?|highway|airport|walkab\\w+|minutes? (?:from|to|away)|close to|near'], ['dining room', 'dining (?:room|area)'], ['natural light', 'natural light|light-filled|sun-?lit|sunny|bright'],
  ['storage', 'storage'], ['workshop', 'workshops?|shed'], ['price change', 'price (?:cut|drop|reduc\\w+|improve\\w+)|reduced'], ['open house', 'open house'],
];
const COMPILED = FEATURES.map(([name, src]) => ({ name, re: new RegExp(`\\b(?:${src})\\b`, 'gi') }));

const UNITS: [string, RegExp, RegExp][] = [
  ['bedrooms', /(\d+(?:\.\d+)?)[ -]*(?:bed(?:room)?s?|br|bd)\b/gi, /bed/i],
  ['bathrooms', /(\d+(?:\.\d+)?)[ -]*(?:full |half )?(?:bath(?:room)?s?|ba)\b/gi, /bath/i],
  ['square feet', /(\d[\d,]*)[ -]*(?:sq\.? ?ft\.?|square[ -]f(?:ee|oo)t|sqft|sf)\b/gi, /sq|square|size|living area|lot/i],
  ['garage spaces', /(\d+)[ -]*(?:car|bay)\b/gi, /garage|parking|carport/i],
  ['stories', /(\d+)[ -]*(?:stor(?:y|ies|ey|eys)|levels?|floors?)\b/gi, /stor|level|floor/i],
  ['acres', /(\d*\.?\d+)[ -]*acres?\b/gi, /acre|lot/i],
  ['price', /\$\s?(\d[\d,.]*\d|\d)(?:\s?k\b)?/gi, /price|cost|fee|due|tax|hoa/i],
];
export const NO = /^(?:no|none|not?\b.*|n\/a|false|0)$/i;
const num = (s: string) => String(parseFloat(s.replace(/,/g, '')));
const numbersIn = (s: string) => (digits(s).match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map(num);
const STOP = new Set('the and with for from this that your you are has have into its our home house property room rooms area space features offers listed listing see schedule tour showing call today details a an of to in on at is it'.split(' '));
const words = (s: string) => normal(digits(s)).split(/[^a-z0-9.]+/).filter(w => w.length > 2 && !STOP.has(w)).map(w => w.replace(/(?:es|s)$/, ''));

export function checkFacts(text: string, facts: Fact[], citations: Citation[], confirmed: string[], extra: string[]): Issue[] {
  const issues: Issue[] = [];
  const usable = facts.filter(f => !NO.test(f.value.trim()));
  const verified = usable.filter(f => f.verified);
  const said = (f: Fact) => /^(?:yes|y|true)$/i.test(f.value.trim()) ? f.label : `${f.label} ${f.value}`;
  const known = extra.join(' ');
  const supports = (list: Fact[], test: (t: string) => boolean) => list.some(f => test(said(f)));

  for (const sentence of sentences(text)) {
    const s = digits(sentence);
    let bad = false, matched = false;
    const miss = (what: string, quote: string, unverified: boolean) => {
      bad = true;
      issues.push({
        code: unverified ? 'fact_unverified' : 'fact_missing', quote,
        message: unverified ? `The ${what} fact isn't marked as checked yet.` : `No property fact covers "${quote.trim()}".`,
        fix: unverified ? 'Check it, then mark the fact as verified.' : 'Add the fact if it is true, or cut the claim.',
      });
    };

    const used = new Set<string>();
    for (const [name, re, keyRe] of UNITS) for (const m of s.matchAll(re)) {
      const value = num(m[1]! + ''), k = /k$/i.test(m[0].trim());
      const n = k ? String(+value * 1000) : value;
      used.add(value); used.add(n);
      const ok = (list: Fact[]) => list.some(f => keyRe.test(`${f.key} ${f.label}`) && numbersIn(said(f)).includes(n))
        || supports(list, t => [...digits(t).matchAll(re)].some(x => num(x[1]!) === n));
      if (ok(verified)) matched = true; else miss(name, original(sentence, m[0]), ok(usable));
    }
    for (const n of numbersIn(sentence)) {
      if (used.has(n)) continue;
      const has = (list: Fact[]) => supports(list, t => numbersIn(t).includes(n));
      if (has(verified) || numbersIn(known).includes(n)) { matched = true; continue; }
      miss('number', original(sentence, n), has(usable));
    }
    const covered = known ? s.split(known).join(' ') : s;
    for (const f of COMPILED) {
      const m = [...covered.matchAll(f.re)][0];
      if (!m) continue;
      const has = (list: Fact[]) => supports(list, t => new RegExp(f.re.source, 'i').test(digits(t)));
      if (has(verified)) { matched = true; continue; }
      miss(f.name, original(sentence, m[0]), has(usable));
    }
    if (bad || confirmed.includes(sentence)) continue;

    // A citation is the model's word for it. Accept it only when the sentence and the fact share real vocabulary.
    const cited = citations.find(c => normal(c.sentence) === normal(sentence));
    const backing = cited ? verified.filter(f => cited.factIds.includes(f.id)) : [];
    const mine = words(sentence);
    if (backing.some(f => words(said(f)).some(w => mine.includes(w)))) matched = true;
    if (extra.some(e => normal(e).length > 3 && normal(sentence).includes(normal(e)))) matched = true;
    if (!matched && !isInvitation(sentence)) {
      issues.push({ code: 'untraced', quote: sentence, confirmable: true, message: 'I can’t match this sentence to a property fact.', fix: 'Add the fact, reword it, or confirm it makes no factual claim.' });
    }
  }
  return issues;
}

/** Calls to action make no claim about the property. Kept narrow on purpose. */
const isInvitation = (s: string) =>
  /^(?:please |to )?(?:schedule|call|text|email|contact|reach out|reply|message|send me|dm|come (?:see|take a look|by)|book|ask me|let me know|get in touch|would you like|want to see|interested|hi|hello|thanks|thank you|best|just listed|now available)\b/i.test(s.trim()) && s.length < 120;

/** Digits were spelled out for matching; find the words she actually wrote. */
function original(sentence: string, match: string): string {
  if (sentence.includes(match)) return match;
  const parts = sentence.split(/(\s+)/);
  for (let len = 1; len <= 9; len += 2) for (let i = 0; i + len <= parts.length; i++) {
    const piece = parts.slice(i, i + len).join('');
    if (digits(piece).includes(match)) return piece.replace(/^[("']+|[)"',.;:!?]+$/g, '');
  }
  return sentence;
}
