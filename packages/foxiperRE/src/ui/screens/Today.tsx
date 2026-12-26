import { useState } from 'react';
import type { Proposal, Task } from '../../core/types.ts';
import { Button, Check } from '../components/bits.tsx';
import { DraftEditor } from '../components/DraftEditor.tsx';
import { StayInTouch } from '../components/Touch.tsx';
import { ProposalCard } from '../components/ProposalCard.tsx';
import { call, clock, count, KIND, showDay, useAction, useApp, useCall } from '../lib.tsx';

const hello = () => { const h = new Date().getHours(); return h < 5 ? 'Still up' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

export function Today() {
  const { data } = useCall('home'), { go } = useApp(), { busy, run } = useAction();
  const [note, setNote] = useState(''), [found, setFound] = useState<Proposal[]>([]);
  if (!data) return <div className="page" aria-busy="true" />;
  const waiting = data.queue.filter(q => q.kind !== 'quiet'), people = waiting.length, name = data.settings.agentName.split(' ')[0];
  const bits = [people && `${count(people, 'person', 'people')} waiting to hear from you`, data.drafts.length && `${count(data.drafts.length, 'draft')} waiting for you`].filter(Boolean);
  const sort = () => run('sort', async () => { const p = await call('propose', { note }); setFound(f => [p, ...f]); setNote(''); });

  return (
    <div className="page">
      <h1 tabIndex={-1}>{hello()}{name && `, ${name}`}.</h1>
      <p className="lead">{bits.length ? `${bits.join(', ')}.` : 'Nothing is waiting on you.'}</p>

      <div className="notebox">
        <label htmlFor="note">What happened?</label>
        <textarea id="note" value={note} onChange={e => setNote(e.target.value)} placeholder="Showed Maple St to the Garcias. They liked the yard, worried about the roof."
          onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && note.trim()) void sort(); }} />
        <div className="row"><p className="hint">Messy is fine. You check everything before it’s saved.</p><Button look="main" disabled={!note.trim()} busy={busy === 'sort'} onClick={sort}>{busy === 'sort' ? 'Sorting…' : 'Sort it out'}</Button></div>
      </div>

      {found.map(p => <ProposalCard key={p.createdAt} proposal={p} onDone={() => setFound(f => f.filter(x => x !== p))} />)}
      {data.proposals.length > 0 && <h2>From Foxiper</h2>}
      {data.proposals.map(p => <ProposalCard key={`f${p.id}`} proposal={p} onDone={() => {}} />)}

      {!data.hasPeople && !data.hasListings && !found.length && (
        <section className="start">
          <h2>Moving in</h2>
          <p>Three things make the rest work. Do them in any order.</p>
          <div className="row wrap"><Button onClick={() => go('settings')}>Enter your broker’s name</Button><Button onClick={() => go('people')}>Bring in your people</Button><Button onClick={() => go('listings')}>Add a property</Button>
            {data.canLoadSample && <Button look="quiet" onClick={() => run('sample', () => call('loadSample'))}>Load sample data</Button>}</div>
        </section>
      )}

      {people > 0 && (
        <section>
          <h2>Waiting to hear from you</h2>
          <ol className="queue">{waiting.slice(0, 12).map(q => (
            <li key={q.contactId}><button type="button" onClick={() => go('people', q.contactId)}><b>{q.name}</b><span className={q.overdue ? 'late' : ''}>{q.reason}</span></button></li>))}</ol>
          {people > 12 && <p className="hint">And {people - 12} more in <button type="button" className="link" onClick={() => go('people')}>People</button>.</p>}
        </section>
      )}
      {data.dates.length > 0 && <section>
        <h2>Dates coming up</h2>
        <ul className="tasks dates">{data.dates.map(d => <li key={`${d.kind}${d.id}`}>
          {d.kind === 'deadline' ? <button type="button" className="tick" aria-label={`Done: ${d.label}`} onClick={() => run('done', () => call('dateDone', { id: d.id, done: true }), 'Done.')}><Check /></button> : <span className="dot" aria-hidden="true" />}
          <div><button type="button" className="name" onClick={() => go(d.open.screen, d.open.record)}>{d.label}</button><span className="hint">{[d.who, d.kind === 'deadline' && 'Contract date', d.time && (/^\d\d:\d\d$/.test(d.time) ? clock(d.time) : d.time)].filter(Boolean).join(' · ')}</span>{d.changing && <span className="late">A change to this is waiting in Deals.</span>}</div>
          <span className={d.date < data.today ? 'when late' : 'when'}>{d.date < data.today && d.kind !== 'showing' ? `Overdue, ${showDay(d.date)}` : showDay(d.date)}</span></li>)}</ul>
      </section>}
      <StayInTouch people={data.queue.filter(q => q.kind === 'quiet')} reach={data.reach} />
      <section>
        <h2>To do</h2>
        <Tasks tasks={data.due} />
        {data.later > 0 && <p className="hint">{count(data.later, 'task')} due after this week.</p>}
        <AddTask />
      </section>
      {data.drafts.length > 0 && <section><h2>Drafts waiting for you</h2>{data.drafts.map(d => <DraftEditor key={d.id} draft={d} where={d.contactName ?? d.groupName ?? d.address ?? undefined} />)}</section>}
    </div>
  );
}

export function Tasks({ tasks }: { tasks: Task[] }) {
  const { run } = useAction(), now = new Date().toLocaleDateString('en-CA');
  if (!tasks.length) return <p className="hint">Nothing due this week.</p>;
  return (
    <ul className="tasks">{tasks.map(t => (
      <li key={t.id}>
        <button type="button" className="tick" aria-label={`Done: ${t.title}`} onClick={() => run('done', () => call('updateTask', { id: t.id, done: true }), 'Done.')}><Check /></button>
        <div><b>{t.title}</b><span className="hint">{[t.contactName, KIND[t.kind]].filter(Boolean).join(' · ')}</span></div>
        <span className={t.due && t.due < now ? 'when late' : 'when'}>{t.due && t.due < now ? `Overdue, ${showDay(t.due)}` : showDay(t.due)}</span>
      </li>))}</ul>
  );
}
export function AddTask({ contactId }: { contactId?: number }) {
  const [title, setTitle] = useState(''), [due, setDue] = useState(''), { busy, run } = useAction();
  return (
    <form className="add-task" onSubmit={async e => { e.preventDefault(); if (title.trim() && await run('add', () => call('addTask', { title, due: due || null, contactId }))) { setTitle(''); setDue(''); } }}>
      <input aria-label="New task" placeholder="Add a task" value={title} onChange={e => setTitle(e.target.value)} /><input type="date" aria-label="Due date" value={due} onChange={e => setDue(e.target.value)} /><Button type="submit" busy={!!busy} disabled={!title.trim()}>Add</Button>
    </form>
  );
}
