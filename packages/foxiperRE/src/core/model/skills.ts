import contractDates from '../../../skills/contract-dates.md?raw';
import contractParties from '../../../skills/contract-parties.md?raw';
import fairHousing from '../../../skills/fair-housing-review.md?raw';
import followUp from '../../../skills/follow-up.md?raw';
import groupEmail from '../../../skills/group-email.md?raw';
import leadQuestions from '../../../skills/lead-questions.md?raw';
import listingCopy from '../../../skills/listing-copy.md?raw';
import noteToTasks from '../../../skills/note-to-tasks.md?raw';
import pricePoints from '../../../skills/price-points.md?raw';
import seasons from '../../../skills/seasons.md?raw';
import sellerUpdate from '../../../skills/seller-update.md?raw';

export interface Skill { name: string; version: string; text: string }
function load(raw: string): Skill {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(raw)!;
  const get = (k: string) => new RegExp(`^${k}: (.+)$`, 'm').exec(m[1]!)![1]!.trim();
  return { name: get('name'), version: get('version'), text: m[2]!.trim() };
}
export const SKILLS = {
  'fair-housing-review': load(fairHousing), 'follow-up': load(followUp), 'group-email': load(groupEmail), 'listing-copy': load(listingCopy), 'note-to-tasks': load(noteToTasks),
  'contract-dates': load(contractDates), 'contract-parties': load(contractParties), 'price-points': load(pricePoints), 'seller-update': load(sellerUpdate),
};
export type SkillName = keyof typeof SKILLS;

/** Shown to her word for word; no model involved. */
export const LEAD_QUESTIONS = Object.fromEntries(load(leadQuestions).text.split(/^## /m).slice(1).map(b => {
  const [title, ...lines] = b.trim().split('\n');
  return [title!.toLowerCase(), lines.filter(l => l.startsWith('- ')).map(l => l.slice(2))];
})) as Record<'buyer' | 'seller', string[]>;

/** Ideas by month, also word for word. */
export function seasonIdeas(month: number): { email: string[]; drop: string[] } {
  const lines = load(seasons).text.split(/^## /m).map(b => b.trim().split('\n')).find(l => l[0] === String(month)) ?? [];
  const of = (k: string) => lines.filter(l => l.startsWith(`- ${k}: `)).map(l => l.slice(k.length + 4));
  return { email: of('email'), drop: of('drop') };
}
