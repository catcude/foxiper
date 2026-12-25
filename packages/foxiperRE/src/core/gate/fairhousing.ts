import type { Issue } from '../types.ts';

/**
 * Phrases that stop an ad. Written for this app, informed by the two source repos' fair-housing notes.
 * A word list can't judge context: the model adds concerns on top of these, and she makes the final call.
 */
interface Rule { re: RegExp; why: string; fix: string; warn?: boolean }

const PLACE = String.raw`(?:neighbou?rhoods?|area|communit(?:y|ies)|street|block|part of town|location|subdivision|streets|town|enclave)`;
const FAITH = String.raw`(?:church(?:es)?|synagogues?|mosques?|temples?|parish(?:es)?|cathedral|chapels?|shul)`;
const PEOPLE = String.raw`(?:famil(?:y|ies)|couples?|singles?|bachelors?|bachelorettes?|newlyweds?|retirees?|seniors?|empty[- ]nesters?|professionals?|students?|kids|children|moms?|dads?|parents|grandparents|millennials|executives?|downsizers?|christians?|jewish|muslims?|catholics?|hispanics?|asians?|americans?|immigrants?|veterans?)`;

const DESCRIBE_HOME = 'Describe the home instead of who might live there.';
const RULES: Rule[] = [
  { re: new RegExp(String.raw`\b(?:perfect|ideal|great|suited|suitable|made|designed|wonderful|best|good|just right|tailored|meant|built) (?:home |house |place |starter home |spot |space )?(?:for|to raise) (?:an? |the |any |your |young |growing |large |small |busy |active |first |mature |working |older )*${PEOPLE}\b`, 'gi'), why: 'This says who should live here.', fix: DESCRIBE_HOME },
  { re: /\b(?:family|kid|child|senior|adult|retiree)[- ]?(?:friendly|oriented)\b/gi, why: 'This suggests a preference about families or age.', fix: DESCRIBE_HOME },
  { re: /\b(?:young|growing|large|small|big|traditional|nuclear) (?:famil(?:y|ies)|couples?|professionals?)\b/gi, why: 'This describes people, not the property.', fix: DESCRIBE_HOME },
  { re: /\b(?:empty[- ]nesters?|bachelor(?:ette)? pad|newlyweds?|young professionals?|mother[- ]in[- ]law (?:suite|unit)|raise (?:a|your) family|start (?:a|your) family)\b/gi, why: 'This points at a kind of household.', fix: 'Name the feature: "separate suite with its own entrance", "second living area".' },
  { re: /\b(?:no (?:kids|children|pets or children)|adults? only|adult (?:living|community)|child-?free|singles only|mature (?:persons?|couple|individuals?|adults?|tenants?|community|residents?))\b/gi, why: 'This excludes people by age or family status.', fix: 'Remove it. Housing for older persons has its own legal test; ask your broker.' },
  { re: new RegExp(String.raw`\b(?:safe|safest|secure|crime-?free|low[- ]crime|family|exclusive|prestigious|integrated|diverse|traditional|desirable|right|better|good|nice|quiet and safe)(?:,? (?:and )?\w+)?,? ${PLACE}\b`, 'gi'), why: 'Describing an area as safe, exclusive or similar can steer people.', fix: 'Say something you can point to, such as a park, a road or a distance.' },
  { re: /\b(?:crime rates?|low crime|crime[- ]free|safety of the (?:area|neighborhood)|feel safe|safe (?:streets?|place|area)|won't have to worry)\b/gi, why: 'Statements about crime or safety can steer people.', fix: 'Remove it. Buyers can look up public safety data themselves.' },
  { re: new RegExp(String.raw`\b(?:near(?:by)?|close to|walk(?:ing distance)?(?:able)? (?:to|from)|steps (?:to|from)|minutes (?:to|from)|by|around the corner from|next to)\b(?:St\.|[^.!?\n]){0,40}\b${FAITH}\b`, 'gi'), why: 'Naming a place of worship can suggest a religious preference.', fix: 'Use a road, a park or a shop to describe the location.' },
  { re: /\b(?:christian|jewish|muslim|catholic|mormon|hindu|kosher|hispanic|latino|latina|asian|african[- ]american|caucasian|white|black|indian|chinese|mexican|korean|vietnamese) (?:famil(?:y|ies)|neighbou?rhood|community|area|people|residents?|households?|owners?|buyers?|kitchen for)\b/gi, why: 'This refers to race, national origin or religion.', fix: 'Remove it.' },
  { re: /\b(?:english[- ]speaking|no (?:foreigners|immigrants)|legal residents? only|american[- ]born|ethnic|ethnicity|restricted community)\b/gi, why: 'This refers to national origin or race.', fix: 'Remove it.' },
  { re: /\b(?:able[- ]bodied|no wheelchairs?|not (?:suitable|suited) for (?:the )?(?:handicapped|disabled|wheelchairs?)|must be able to (?:climb|walk|live independently)|healthy only|mentally ill|handicapped?|crippled)\b/gi, why: 'This refers to disability.', fix: 'State the feature: "second-floor unit, stairs only" or "step-free entry".' },
  { re: /\b(?:males?|females?|m[ea]n|wom[ea]n|gentlem[ea]n|lad(?:y|ies)) (?:only|preferred|tenant|roommate)\b/gi, why: 'This refers to sex.', fix: 'Remove it.' },
  { re: /\b(?:good|great|best|top|top[- ]rated|excellent|highly rated|desirable|award[- ]winning|sought[- ]after|exemplary|blue ribbon) (?:\w+ )?(?:schools?|school districts?|isd)\b/gi, why: 'Rating schools can stand in for who lives in an area.', fix: 'Name the assigned district as a fact, without rating it, and suggest buyers confirm it.' },
  { re: /\b(?:no section 8|section 8|no vouchers)\b/gi, why: 'Some places protect source of income.', fix: 'Ask your broker before mentioning it.', warn: true },
  { re: /\bmaster (?:bed(?:room)?|bath(?:room)?|suite|retreat|closet)\b/gi, why: 'Many MLSs and brokers now prefer "primary".', fix: 'Try "primary bedroom".', warn: true },
];

export function fairHousing(text: string, ignore: string[] = []): { blocks: Issue[]; warnings: Issue[] } {
  // Addresses and names come out first, so "12 Church Street" and "Temple, TX" don't trip the religion rule.
  let t = text.replace(/[’‘]/g, "'").replace(/[‐-―]/g, '-');
  for (const s of ignore) if (s.trim().length > 2) t = t.split(s).join('\u0002'.repeat(s.length));
  t = t.replace(/\b(?:\d+ )?[A-Z][a-z]+ (?:Street|St|Road|Rd|Lane|Ln|Drive|Dr|Avenue|Ave|Blvd|Way|Court|Ct)\b/g, m => '\u0002'.repeat(m.length));
  const blocks: Issue[] = [], warnings: Issue[] = [], taken: [number, number][] = [];
  for (const r of RULES) for (const m of t.matchAll(r.re)) {
    const at: [number, number] = [m.index, m.index + m[0].length];
    if (taken.some(([a, b]) => at[0] < b && a < at[1])) continue;
    taken.push(at);
    (r.warn ? warnings : blocks).push({ code: r.warn ? 'wording' : 'fair_housing', message: r.why, fix: r.fix, quote: text.slice(...at) });
  }
  return { blocks, warnings };
}
