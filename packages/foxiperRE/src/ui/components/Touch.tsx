import { useState } from 'react';
import { TOUCHES, type QueueItem, type Touch } from '../../core/types.ts';
import { call, count, today, TOUCH, useAction, useApp } from '../lib.tsx';
import { Button } from './bits.tsx';

interface Logged { id: number; before: string | null; text: string }
function useLog() {
  const [last, setLast] = useState<Logged | null>(null), { busy, run } = useAction();
  const log = (contactId: number, name: string, kind: Touch, day?: string) => run('log', async () => { const r = await call('logTouch', { contactId, kind, day }); setLast({ ...r, text: `Logged: ${TOUCH[kind].toLowerCase()}, ${name}.` }); });
  const undo = () => run('undo', async () => { await call('undoTouch', { id: last!.id, before: last!.before }); setLast(null); });
  const note = <p className="logged" role="status">{last && <>{last.text} <button type="button" className="link" onClick={undo}>Undo</button></>}</p>;
  return { log, note, busy: !!busy };
}
const Ways = ({ name, pick, busy }: { name: string; pick(k: Touch): void; busy: boolean }) => (
  <div className="ways" role="group" aria-label={`How you were in touch with ${name}`}>{TOUCHES.map(k => <Button key={k} disabled={busy} onClick={() => pick(k)}>{TOUCH[k]}</Button>)}</div>
);

/** On someone's page: press what happened, and the history keeps itself. */
export function LogTouch({ id, name }: { id: number; name: string }) {
  const { log, note, busy } = useLog(), [day, setDay] = useState(today());
  return (
    <section>
      <h3>Were you in touch?</h3>
      <div className="row wrap"><Ways name={name} busy={busy} pick={k => log(id, name, k, day)} /><input type="date" aria-label="When" className="short-date" max={today()} value={day} onChange={e => setDay(e.target.value || today())} /></div>
      {note}
    </section>
  );
}

/** On Today: a short list she can finish in a week. */
export function StayInTouch({ people, reach }: { people: QueueItem[]; reach: { goal: number; done: number; more: number } }) {
  const { go } = useApp(), { log, note, busy } = useLog(), [open, setOpen] = useState<number | null>(null);
  if (!reach.goal || (!people.length && !reach.done)) return null;
  return (
    <section>
      <h2>Staying in touch</h2>
      <p>{people.length ? <>You’ve reached {count(reach.done, 'person', 'people')} this week. {people.length === 1 ? 'Here’s one more' : `Here are ${people.length} more`} for whenever you have a minute.</> : 'That’s everyone for this week.'}</p>
      {people.length > 0 && <ul className="reach">{people.map(q => (
        <li key={q.contactId}>
          <div><button type="button" className="name" onClick={() => go('people', q.contactId)}>{q.name}</button><span className="hint">{q.reason}</span></div>
          <Button look="quiet" aria-expanded={open === q.contactId} onClick={() => setOpen(open === q.contactId ? null : q.contactId)}>I reached them<span className="sr">, {q.name}</span></Button>
          {open === q.contactId && <Ways name={q.name} busy={busy} pick={k => { setOpen(null); void log(q.contactId, q.name, k); }} />}
        </li>))}</ul>}
      {note}
      {reach.more > 0 && <p className="hint">{count(reach.more, 'other can', 'others can')} wait. Change how many you see each week in <button type="button" className="link" onClick={() => go('settings')}>Settings</button>.</p>}
    </section>
  );
}
