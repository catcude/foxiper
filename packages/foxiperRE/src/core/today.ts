import { addDays, daysBetween, parseDay } from './dates.ts';
import type { Store } from './store.ts';
import type { Contact, QueueItem, Task } from './types.ts';

const QUIET_AFTER = 14;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

function when(due: string | null, today: string): string {
  if (!due) return '';
  const d = daysBetween(today, due);
  if (d < 0) return `, ${plural(-d, 'day')} overdue`;
  if (d === 0) return ', due today';
  if (d === 1) return ', due tomorrow';
  return `, due in ${d} days`;
}

/**
 * Who to contact, in order: promises she made, deadlines they stated, then time since last contact.
 * It uses recorded facts only. Nothing here guesses who will buy or sell.
 */
export function leadQueue(contacts: Contact[], tasks: Task[], today: string, rhythms: Map<number, number> = new Map()): QueueItem[] {
  const out: QueueItem[] = [], seen = new Set<number>();
  const push = (c: Contact, i: Omit<QueueItem, 'contactId' | 'name' | 'role'>) => {
    if (seen.has(c.id) || c.doNotContact) return;
    seen.add(c.id); out.push({ contactId: c.id, name: c.name, role: c.role, ...i });
  };
  const byId = new Map(contacts.map(c => [c.id, c]));
  for (const kind of ['promise', 'deadline'] as const) {
    const list = tasks.filter(t => t.kind === kind && t.contactId && !t.doneAt)
      .sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.id - b.id);
    for (const t of list) {
      const c = byId.get(t.contactId!);
      if (c) push(c, { kind, due: t.due, overdue: !!t.due && t.due < today, taskId: t.id, reason: `${kind === 'promise' ? 'You promised' : 'Their deadline'}: ${t.title}${when(t.due, today)}` });
    }
  }
  // Furthest past the gap she chose comes first. Someone she hasn't placed anywhere waits behind everyone she has.
  const quiet = contacts.map(c => ({ c, days: daysBetween((c.lastContact ?? c.createdAt).slice(0, 10), today), every: rhythms.get(c.id) ?? null }))
    .map(x => ({ ...x, placed: x.every !== null || x.c.role !== 'other', over: x.days / (x.every ?? QUIET_AFTER) }))
    .filter(x => x.over >= 1 || (!x.c.lastContact && x.placed)).sort((a, b) => +b.placed - +a.placed || b.over - a.over || a.c.id - b.c.id);
  for (const { c, days, every } of quiet) {
    push(c, { kind: 'quiet', due: null, overdue: false, taskId: null, reason: c.lastContact ? `Last contact ${plural(days, 'day')} ago${every ? `. You planned on every ${every}` : ''}` : 'No conversation recorded yet' });
  }
  return out;
}

export function todayView(s: Store) {
  const today = s.today(), tasks = s.tasks();
  const all = leadQueue(s.contacts(), tasks, today, s.rhythms());
  // Staying in touch is a short list she can finish in a week, not everyone she has ever met.
  const goal = s.settings().weeklyReach, done = s.reachedSince(addDays(today, -((parseDay(today)!.getDay() + 6) % 7))).size, left = Math.max(0, goal - done);
  const quiet = all.filter(q => q.kind === 'quiet');
  return { today, queue: [...all.filter(q => q.kind !== 'quiet'), ...quiet.slice(0, left)], reach: { goal, done, more: Math.max(0, quiet.length - left) }, due: tasks.filter(t => !t.due || daysBetween(today, t.due) <= 7), later: tasks.filter(t => t.due && daysBetween(today, t.due) > 7).length };
}
