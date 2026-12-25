import { useEffect, useState } from 'react';
import type { Recipients } from '../../core/types.ts';
import { Button, Field, Tick } from '../components/bits.tsx';
import { DraftEditor } from '../components/DraftEditor.tsx';
import { call, count, showDay, today, useAction, useCall } from '../lib.tsx';
import { Inline } from './People.tsx';

const EVERY: [number | null, string][] = [[14, 'Every 2 weeks'], [30, 'Every month'], [60, 'Every 2 months'], [90, 'Every 3 months'], [180, 'Twice a year'], [365, 'Once a year'], [null, 'No reminders']];
const WHY: Record<Recipients['out'][number]['why'], string> = { permission: 'without recorded permission', opted_out: 'opted out', refused: 'said no to email', no_email: 'without an email address' };

export function NewGroup({ done }: { done(id: number): void }) {
  const [name, setName] = useState(''), { busy, run } = useAction();
  return (
    <form className="new-group" onSubmit={e => { e.preventDefault(); if (name.trim()) void run('add', async () => { const g = await call('saveGroup', { name }); setName(''); done(g.id); }); }}>
      <Field label="New group" hint="Renters, homeowners, buyers in Round Rock">{(id, h) => <input id={id} aria-describedby={h} value={name} onChange={e => setName(e.target.value)} />}</Field>
      <Button type="submit" disabled={!name.trim()} busy={!!busy}>Make it</Button>
    </form>
  );
}

export function GroupPage({ id, gone }: { id: number; gone(): void }) {
  const { data, error } = useCall('group', { id }), { busy, run } = useAction();
  const [q, setQ] = useState(''), [topic, setTopic] = useState(''), [removing, setRemoving] = useState(false), [asking, setAsking] = useState(false);
  useEffect(() => { if (error) gone(); }, [error]);                       // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return <div aria-busy="true" />;
  const { group: g, contacts, recipients, drafts, ideas } = data, members = new Set(data.memberIds);
  const shown = contacts.filter(c => (q ? c.name.toLowerCase().includes(q.toLowerCase()) : members.has(c.id)));
  const missing = recipients.out.filter(o => o.why === 'permission');
  const others = Object.entries(WHY).map(([k, label]) => [recipients.out.filter(o => o.why === k).length, label] as const).filter(([n]) => n);
  return (
    <>
      <h2 className="big">{g.name}</h2>
      <p className="hint">{count(g.members, 'person', 'people')}</p>
      <div className="two group-settings">
        <Inline label="Name" value={g.name} save={name => run('name', () => call('saveGroup', { id, name, everyDays: g.everyDays }))} />
        <Field label="Be in touch">{fid => <select id={fid} value={String(g.everyDays)} onChange={e => run('every', () => call('saveGroup', { id, name: g.name, everyDays: e.target.value === 'null' ? null : +e.target.value }))}>{EVERY.map(([n, label]) => <option key={label} value={String(n)}>{label}</option>)}</select>}</Field>
      </div>

      <section>
        <h3>Who’s in it</h3>
        <input type="search" aria-label="Find people to add" placeholder="Type a name to add someone" value={q} onChange={e => setQ(e.target.value)} />
        <ul className="members">{shown.slice(0, 60).map(c => <li key={c.id}><label className="pick"><Tick checked={members.has(c.id)} save={on => run('member', () => call('setMember', { groupId: id, contactId: c.id, on }))} /><span>{c.name}<small>{c.lastContact ? `Last contact ${showDay(c.lastContact)}` : 'No conversation recorded yet'}</small></span></label></li>)}</ul>
        {!shown.length && <p className="hint">{q ? `Nobody matches "${q}".` : 'Nobody yet.'}</p>}
        {shown.length > 60 && <p className="hint">And {shown.length - 60} more. Type a name to narrow it down.</p>}
      </section>

      <section>
        <h3>Email the group</h3>
        <p>{recipients.to.length ? `${count(recipients.to.length, 'person', 'people')} can get it.` : 'Nobody can get one yet.'}{others.length > 0 && ` Left out: ${others.map(([n, label]) => `${n} ${label}`).join(', ')}.`}</p>
        {missing.length > 0 && !asking && <p><button type="button" className="link" onClick={() => setAsking(true)}>Record permission for {count(missing.length, 'person', 'people')}</button></p>}
        {asking && missing.length > 0 && <Ask people={missing} close={() => setAsking(false)} />}
        <form className="compose" onSubmit={async e => { e.preventDefault(); if (await run('draft', () => call('draftGroup', { groupId: id, topic }))) setTopic(''); }}>
          <Field label="What’s it about?">{fid => <input id={fid} value={topic} onChange={e => setTopic(e.target.value)} placeholder={ideas.email[0]} />}</Field>
          <div className="starters ideas" role="group" aria-label="Ideas for this month">{ideas.email.map(x => <button type="button" key={x} onClick={() => setTopic(x)}>{x}</button>)}</div>
          <div className="row"><Button type="submit" disabled={!topic.trim()} busy={busy === 'draft'}>{busy === 'draft' ? 'Writing…' : 'Draft it'}</Button><Button look="quiet" onClick={() => run('blank', () => call('blankDraft', { type: 'group_email', purpose: 'marketing', contactId: null, propertyId: null, groupId: id }))}>Write it myself</Button></div>
        </form>
        {drafts.map(d => <DraftEditor key={d.id} draft={d} />)}
      </section>

      <section>
        <h3>Little things to drop off this month</h3>
        <ul className="drops">{ideas.drop.map(x => <li key={x}>{x}</li>)}</ul>
        <p className="hint">Keep gifts a thank-you, never a trade for a referral. Texas limits what agents can give for those, so ask your broker.</p>
      </section>
      <p className="row end">{removing ? <><span>Delete this group? The people stay.</span><Button look="danger" onClick={() => run('delete', async () => { await call('deleteGroup', { id }); gone(); })}>Delete</Button><Button look="quiet" onClick={() => setRemoving(false)}>Keep</Button></> : <Button look="quiet" onClick={() => setRemoving(true)}>Delete this group</Button>}</p>
    </>
  );
}

/** One date and reason for the people she ticks. Nobody is ticked for her. */
function Ask({ people, close }: { people: Recipients['out']; close(): void }) {
  const [pick, setPick] = useState<Set<number>>(new Set()), [date, setDate] = useState(today()), [how, setHow] = useState(''), { busy, run } = useAction();
  return (
    <form className="ask" onSubmit={async e => { e.preventDefault(); if (await run('save', () => call('recordEmailPermission', { ids: [...pick], obtainedAt: date, source: how }), 'Saved.')) close(); }}>
      <fieldset><legend>Who agreed to get email from you?</legend>
        <div className="members">{people.map(p => <label key={p.id} className="pick"><input type="checkbox" checked={pick.has(p.id)} onChange={() => { const n = new Set(pick); if (!n.delete(p.id)) n.add(p.id); setPick(n); }} /><span>{p.name}</span></label>)}</div></fieldset>
      <div className="two"><Field label="When">{id => <input id={id} type="date" max={today()} value={date} onChange={e => setDate(e.target.value)} />}</Field><Field label="How they agreed">{id => <input id={id} value={how} onChange={e => setHow(e.target.value)} placeholder="Said yes at closing" />}</Field></div>
      <div className="row"><Button type="submit" busy={!!busy} disabled={!pick.size || !how.trim()}>Save for {count(pick.size, 'person', 'people')}</Button><Button look="quiet" onClick={close}>Cancel</Button></div>
    </form>
  );
}
