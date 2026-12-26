import { useEffect, useState } from 'react';
import type { Checklist as List, ChecklistItem, ListKind, ListOwner } from '../../core/lists.ts';
import { call, showDay, useAction } from '../lib.tsx';
import { Button, Tick } from './bits.tsx';

/** She sees the next few. One she just ticked stays put until she leaves, so a slip is easy to undo. */
const SHORT = 6;

/** A list she ticks off. The starting lines are ours; the list is hers. */
export function Checklist({ title, list, kind, owner, intro }: { title: string; list: List | null; kind: ListKind; owner: ListOwner; intro: string }) {
  const [all, setAll] = useState(false), [edit, setEdit] = useState(false), [text, setText] = useState(''), [just, setJust] = useState<number[]>([]), { busy, run } = useAction();
  if (!list) return <section><h3>{title}</h3><p className="hint">{intro}</p><p className="after-hint"><Button busy={busy === 'start'} onClick={() => run('start', () => call('startList', { kind, owner }))}>Start this checklist</Button></p></section>;
  const done = list.items.filter(i => i.done).length, open = list.items.filter(i => !i.done), shown = all || edit ? list.items : list.items.filter(i => !i.done || just.includes(i.id)).slice(0, SHORT + just.length), hidden = list.items.length - shown.length;
  return (
    <section className="checklist">
      <div className="row wrap"><h3>{title}</h3><span className="spacer" /><span className="hint">{done} of {list.items.length} done</span><Button look="quiet" aria-pressed={edit} onClick={() => setEdit(!edit)}>{edit ? 'Finish editing' : 'Edit list'}<span className="sr">, {title}</span></Button></div>
      <progress max={list.items.length || 1} value={done} aria-label={`${title} progress`} />
      {!open.length && list.items.length > 0 && !edit && <p className="confirmed">All done.</p>}
      <ul>{shown.map(i => edit ? <EditRow key={i.id} i={i} /> : (
        <li key={i.id}><label className={i.done ? 'pick ticked' : 'pick'}><Tick checked={i.done} save={v => { setJust(j => [...j.filter(x => x !== i.id), ...(v ? [i.id] : [])]); return run('tick', () => call('updateItem', { id: i.id, done: v })); }} /><span>{i.text}</span></label></li>))}</ul>
      {!edit && (hidden > 0 || all) && <button type="button" className="link" onClick={() => setAll(!all)}>{all ? 'Show only what’s next' : `Show all ${list.items.length}`}<span className="sr">, {title}</span></button>}
      {edit && <>
        <form className="add-line" onSubmit={async e => { e.preventDefault(); if (text.trim() && await run('add', () => call('addItem', { listId: list.id, text }))) setText(''); }}><input aria-label={`New line for ${title}`} placeholder="Add a line" value={text} onChange={e => setText(e.target.value)} /><Button type="submit" disabled={!text.trim()}>Add</Button></form>
        <div className="row wrap"><Button onClick={() => run('keep', () => call('saveListAsStart', { listId: list.id }), 'New lists will start like this one.')}>Start new lists like this one</Button><span className="hint">Ticks aren’t copied.</span></div>
      </>}
      <label className="pick review"><Tick checked={!!list.reviewedAt} save={on => run('review', () => call('setListReviewed', { kind, on }))} /><span>My broker has reviewed the starting list<small>{list.reviewedAt ? `You ticked this ${showDay(list.reviewedAt).toLowerCase() === 'today' ? 'today' : `on ${showDay(list.reviewedAt)}`}.` : list.own ? 'You changed it, so have your broker look at it again.' : 'It’s a starting point for your broker to review, not legal advice.'}</small></span></label>
    </section>
  );
}
function EditRow({ i }: { i: ChecklistItem }) {
  const [v, setV] = useState(i.text), { run } = useAction();
  useEffect(() => setV(i.text), [i.text]);
  const move = (by: 1 | -1) => run('move', () => call('moveItem', { id: i.id, by }));
  return (
    <li className="edit-row">
      <input aria-label={`Line: ${i.text}`} value={v} onChange={e => setV(e.target.value)} onBlur={() => { if (v.trim() && v.trim() !== i.text) void run('text', () => call('updateItem', { id: i.id, text: v })); else setV(i.text); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />
      <button type="button" className="x" aria-label={`Move up: ${i.text}`} onClick={() => move(-1)}>↑</button><button type="button" className="x" aria-label={`Move down: ${i.text}`} onClick={() => move(1)}>↓</button>
      <button type="button" className="x" aria-label={`Remove: ${i.text}`} onClick={() => run('del', () => call('deleteItem', { id: i.id }))}>×</button>
    </li>
  );
}
