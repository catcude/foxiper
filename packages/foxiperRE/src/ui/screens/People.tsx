import { useEffect, useMemo, useRef, useState } from 'react';
import type { ImportPreview } from '../../core/csv.ts';
import type { Channel, Contact, Proposal, Purpose, Role, Side } from '../../core/types.ts';
import { Button, Dialog, Field, Tick } from '../components/bits.tsx';
import { DraftEditor } from '../components/DraftEditor.tsx';
import { ProposalCard } from '../components/ProposalCard.tsx';
import { call, count, HOW, ROLE, showDay, today, useAction, useCall } from '../lib.tsx';
import { LogTouch } from '../components/Touch.tsx';
import { GroupPage, NewGroup } from './Groups.tsx';
import { AddTask, Tasks } from './Today.tsx';

export function People({ record }: { record: number | null }) {
  const { data } = useCall('contacts'), { data: groups } = useCall('groups'), [tab, setTab] = useState<'everyone' | 'groups'>('everyone'), [gid, setGid] = useState<number | null>(null), [id, setId] = useState(record), [q, setQ] = useState(''), [open, setOpen] = useState<'add' | 'import' | null>(null);
  useEffect(() => { if (record) { setId(record); setTab('everyone'); } }, [record]);
  const shown = useMemo(() => (data ?? []).filter(c => `${c.name} ${c.email} ${c.phone}`.toLowerCase().includes(q.toLowerCase())), [data, q]);
  if (!data) return <div className="page" aria-busy="true" />;
  const current = data.find(c => c.id === id) ?? null;
  return (
    <div className="page split">
      <div className="split-list">
        <h1 tabIndex={-1}>People</h1>
        <div className="segments" role="group" aria-label="Show">{(['everyone', 'groups'] as const).map(t => <button type="button" key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t === 'everyone' ? 'Everyone' : 'Groups'}</button>)}</div>
        {tab === 'groups' ? <>
          <NewGroup done={setGid} />
          <ul className="list">{(groups ?? []).map(g => <li key={g.id}><button type="button" aria-current={g.id === gid || undefined} onClick={() => setGid(g.id)}><b>{g.name}</b><span>{count(g.members, 'person', 'people')}</span></button></li>)}</ul>
        </> : <>
        <div className="row wrap"><Button onClick={() => setOpen('add')}>Add someone</Button><Button look="quiet" onClick={() => setOpen('import')}>Import</Button></div>
        {data.length > 0 && <input type="search" aria-label="Find someone" placeholder="Find someone" value={q} onChange={e => setQ(e.target.value)} />}
        <ul className="list">{shown.map(c => <li key={c.id}><button type="button" aria-current={c.id === id || undefined} onClick={() => setId(c.id)}><b>{c.name}</b><span>{c.doNotContact ? 'Do not contact' : ROLE[c.role]}</span></button></li>)}</ul>
        {data.length > 0 && !shown.length && <p className="hint">Nobody matches "{q}".</p>}
        </>}
      </div>
      <div className="split-detail">
        {tab === 'groups' ? (gid ? <GroupPage key={gid} id={gid} gone={() => setGid(null)} /> : <p className="empty">{groups?.length ? 'Pick a group to see who’s in it or write to them.' : 'Groups are for people you help in the same way, like renters or homeowners. Make one on the left.'}</p>)
          : current ? <Person key={current.id} id={current.id} gone={() => setId(null)} />
          : <p className="empty">{data.length ? 'Pick someone to see their history and what’s next.' : 'Nobody here yet. Add someone, or import a spreadsheet you already keep.'}</p>}
      </div>
      {open === 'add' && <AddPerson close={() => setOpen(null)} done={c => { setOpen(null); setId(c.id); }} />}
      {open === 'import' && <Import close={() => setOpen(null)} />}
    </div>
  );
}

function AddPerson({ close, done }: { close(): void; done(c: Contact): void }) {
  const [f, setF] = useState({ name: '', role: 'other' as Role, phone: '', email: '', source: '', address: '' }), { busy, run } = useAction();
  const text = (k: 'name' | 'phone' | 'email' | 'source' | 'address', label: string, type = 'text') => <Field label={label}>{id => <input id={id} type={type} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} />}</Field>;
  return (
    <Dialog title="Add someone" onClose={close}>
      <form onSubmit={e => { e.preventDefault(); void run('add', async () => done(await call('addContact', f))); }}>
        {text('name', 'Name')}
        <Field label="They are a">{id => <select id={id} value={f.role} onChange={e => setF({ ...f, role: e.target.value as Role })}>{Object.entries(ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
        <div className="two">{text('phone', 'Phone', 'tel')}{text('email', 'Email', 'email')}</div>
        {text('address', 'Mailing address, for letters')}
        {text('source', 'How you met')}
        <footer><Button type="submit" look="main" busy={!!busy} disabled={!f.name.trim()}>Add {f.name.trim().split(' ')[0] || 'them'}</Button></footer>
      </form>
    </Dialog>
  );
}

function Import({ close }: { close(): void }) {
  const [text, setText] = useState(''), [p, setP] = useState<ImportPreview | null>(null), [pick, setPick] = useState<Set<number>>(new Set()), [group, setGroup] = useState(''), { busy, run } = useAction();
  const read = (file?: File) => file && run('read', async () => { const t = await file.text(), r = await call('previewImport', { text: t }); setText(t); setP(r); setPick(new Set(/^\uFEFF?\s*BEGIN:VCARD/i.test(t) ? [] : r.rows.filter(x => !x.problem && !x.duplicateOf).map(x => x.line))); });
  return (
    <Dialog title="Import people" onClose={close} wide>
      {!p ? <Field label="Choose a file" hint="A CSV from your old system, or a vCard from the Contacts app: select people, then File, Export, Export vCard. Nothing is saved until you’ve seen it.">{(id, h) => <input id={id} aria-describedby={h} type="file" accept=".csv,.vcf,text/csv,text/vcard" onChange={e => void read(e.target.files?.[0])} />}</Field> : <>
        <p>Using {p.used.join(', ')}.{p.ignored.length > 0 && ` Skipping ${p.ignored.join(', ')}.`}</p>
        {p.refused.length > 0 && <p className="notice">I won’t import {p.refused.join(', ')}. This app doesn’t keep that about anyone.</p>}
        <p className="hint">Tick the people who belong here. Permission to call, text or email starts as not recorded for everyone.</p>
        <Field label="Put them in a group" hint="Leave blank for none. A new name makes a new group.">{(id, h) => <input id={id} aria-describedby={h} value={group} onChange={e => setGroup(e.target.value)} />}</Field>
        <div className="scroll"><table><thead><tr><th><span className="sr">Import</span></th><th>Name</th><th>Phone</th><th>Email</th><th>Role</th><th>Note</th></tr></thead>
          <tbody>{p.rows.map(r => <tr key={r.line}><td><input type="checkbox" aria-label={`Import ${r.name || `row ${r.line}`}`} disabled={!!r.problem} checked={pick.has(r.line)} onChange={() => { const n = new Set(pick); if (!n.delete(r.line)) n.add(r.line); setPick(n); }} /></td><td>{r.name}</td><td>{r.phone}</td><td>{r.email}</td><td>{ROLE[r.role]}</td><td>{r.problem ?? (r.duplicateOf && `Looks like ${r.duplicateOf}`)}</td></tr>)}</tbody></table></div>
        <footer><Button look="main" busy={busy === 'go'} disabled={!pick.size} onClick={async () => { if (await run('go', () => call('importContacts', { text, lines: [...pick], group }), `Imported ${count(pick.size, 'person', 'people')}.`)) close(); }}>Import {count(pick.size, 'person', 'people')}</Button></footer>
      </>}
    </Dialog>
  );
}

function Person({ id, gone }: { id: number; gone(): void }) {
  const { data } = useCall('contact', { id }), { busy, run } = useAction();
  const [side, setSide] = useState<Side | null>(null), [note, setNote] = useState(''), [found, setFound] = useState<Proposal | null>(null);
  const [goal, setGoal] = useState(''), [channel, setChannel] = useState<'text' | 'email' | 'letter'>('email'), [purpose, setPurpose] = useState<Purpose>('marketing'), [removing, setRemoving] = useState(false);
  if (!data) return <div aria-busy="true" />;
  const { contact: c, interactions, tasks, drafts, questions, groups, inGroups } = data;
  const both = c.role === 'both', now: Side | null = both ? side ?? 'buyer' : c.role === 'buyer' || c.role === 'seller' ? c.role : null;
  const mine = <T extends { side: Side | null }>(x: T[]) => (both ? x.filter(i => !i.side || i.side === now) : x);
  const patch = (p: Partial<Contact>) => run('save', () => call('updateContact', { id, patch: p }));

  return (
    <>
      <div className="person-head">
        <div><h2 className="big">{c.name}</h2><p className="hint">{[c.phone, c.email, c.source && `Met through: ${c.source}`].filter(Boolean).join(' · ') || 'No contact details yet'}</p></div>
        <Field label="They are a">{fid => <select id={fid} value={c.role} onChange={e => patch({ role: e.target.value as Role })}>{Object.entries(ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
      </div>
      {both && <div className="segments" role="group" aria-label="Which side">{(['buyer', 'seller'] as const).map(s => <button type="button" key={s} aria-pressed={now === s} onClick={() => setSide(s)}>{s === 'buyer' ? 'Buying' : 'Selling'}</button>)}</div>}
      {now && <Inline label={now === 'buyer' ? 'Where they are with buying' : 'Where they are with selling'} value={now === 'buyer' ? c.buyerStage : c.sellerStage} placeholder={now === 'buyer' ? 'Touring, waiting on a lender…' : 'Thinking about it, painting first…'} save={v => patch(now === 'buyer' ? { buyerStage: v } : { sellerStage: v })} />}

      <LogTouch id={id} name={c.name.split(' ')[0]!} />

      <section>
        <h3>Next</h3>
        <div className="two next"><Inline label="Next step" value={c.nextStep} placeholder="What happens next?" save={v => patch({ nextStep: v })} /><Field label="By">{fid => <input id={fid} type="date" value={c.nextStepDue ?? ''} onChange={e => patch({ nextStepDue: e.target.value || null })} />}</Field></div>
        {mine(tasks).length > 0 && <Tasks tasks={mine(tasks)} />}
        <AddTask contactId={id} />
      </section>

      <section>
        <h3>After a conversation</h3>
        {found ? <ProposalCard proposal={found} fixedContact onDone={() => { setFound(null); setNote(''); }} /> : <div className="notebox small">
          <textarea aria-label={`Note about ${c.name}`} placeholder="Type it, or press your Mac’s dictation key and talk." value={note} onChange={e => setNote(e.target.value)} />
          <div className="row"><p className="hint">You’ll get a summary, tasks and a follow-up to check.</p><Button disabled={!note.trim()} busy={busy === 'note'} onClick={() => run('note', async () => { const p = await call('propose', { note, contactId: id }); setFound({ ...p, side: both ? now : p.side }); })}>{busy === 'note' ? 'Reading…' : 'Sum it up'}</Button></div>
        </div>}
      </section>

      <section>
        <h3>Write to {c.name.split(' ')[0]}</h3>
        {c.doNotContact ? <p>You marked {c.name} as do not contact, so I won’t draft anything.</p> : <form className="compose" onSubmit={async e => { e.preventDefault(); if (await run('draft', () => call('draftFollowUp', { contactId: id, goal, channel, purpose, side: now }))) setGoal(''); }}>
          <Field label="What should it say?">{fid => <input id={fid} value={goal} onChange={e => setGoal(e.target.value)} placeholder="Answer the roof question" />}</Field>
          <div className="two">
            <Field label="Send as">{fid => <select id={fid} value={channel} onChange={e => setChannel(e.target.value as 'text' | 'email' | 'letter')}><option value="email">Email</option><option value="text">Text</option><option value="letter">Letter you write by hand</option></select>}</Field>
            <Field label="Reason">{fid => <select id={fid} value={purpose} onChange={e => setPurpose(e.target.value as Purpose)}><option value="marketing">Marketing or staying in touch</option><option value="service">Answering something they asked about</option></select>}</Field>
          </div>
          <div className="row"><Button type="submit" busy={busy === 'draft'} disabled={!goal.trim()}>{busy === 'draft' ? 'Writing…' : 'Draft it'}</Button><Button look="quiet" onClick={() => run('blank', () => call('blankDraft', { type: channel === 'text' ? 'follow_up_text' : channel === 'letter' ? 'letter' : 'follow_up_email', purpose, contactId: id, propertyId: null }))}>Write it myself</Button></div>
        </form>}
        {drafts.map(d => <DraftEditor key={d.id} draft={d} />)}
      </section>

      <Permissions c={c} />

      <section>
        <h3>Groups and mail</h3>
        {groups.length ? <div className="chips">{groups.map(g => <label key={g.id}><Tick checked={inGroups.includes(g.id)} save={on => run('member', () => call('setMember', { groupId: g.id, contactId: id, on }))} />{g.name}</label>)}</div> : <p className="hint">No groups yet. Make one under Groups.</p>}
        <Inline label="Mailing address" value={c.address} placeholder="For letters and drop-bys" save={v => patch({ address: v })} />
      </section>

      <section>
        <h3>History</h3>
        {mine(interactions).length ? <ol className="history">{mine(interactions).map(i => <li key={i.id}><time dateTime={i.happenedAt}>{showDay(i.happenedAt)}</time><div><p>{i.summary || i.rawNote || HOW[i.kind]}</p>{i.stated.length > 0 && <ul className="stated">{i.stated.map((s, n) => <li key={n}>{s}</li>)}</ul>}{i.summary && i.rawNote && <details><summary>{i.summary.startsWith('Sent ') ? 'What it said' : 'Your note'}</summary><p>{i.rawNote}</p></details>}</div></li>)}</ol> : <p className="hint">No conversations yet.</p>}
      </section>
      {now && <details className="questions"><summary>Good questions to ask {now === 'buyer' ? 'a buyer' : 'a seller'}</summary><ul>{questions[now].map(x => <li key={x}>{x}</li>)}</ul></details>}
      <p className="row end">{removing ? <><span>Delete {c.name} and all their history?</span><Button look="danger" onClick={async () => { if (await run('delete', () => call('deleteContact', { id }), 'Deleted.')) gone(); }}>Delete</Button><Button look="quiet" onClick={() => setRemoving(false)}>Keep</Button></> : <Button look="quiet" onClick={() => setRemoving(true)}>Delete this person</Button>}</p>
    </>
  );
}

/** Saves when she leaves the field. */
export function Inline({ label, value, placeholder, save, hint, type = 'text' }: { label: string; value: string; placeholder?: string; save(v: string): unknown; hint?: string; type?: string }) {
  const [v, setV] = useState(value), typing = useRef(false);
  useEffect(() => { if (!typing.current) setV(value); }, [value]);
  return <Field label={label} hint={hint}>{(id, h) => <input id={id} type={type} aria-describedby={h} value={v} placeholder={placeholder} onFocus={() => { typing.current = true; }} onChange={e => setV(e.target.value)} onBlur={() => { typing.current = false; if (v.trim() !== value) save(v.trim()); }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />}</Field>;
}

const CH: Record<Channel, string> = { call: 'Call', text: 'Text', email: 'Email' };
function Permissions({ c }: { c: Contact }) {
  const [edit, setEdit] = useState<Channel | null>(null), [date, setDate] = useState(today()), [how, setHow] = useState(''), { run } = useAction();
  const set = (channel: Channel, status: 'yes' | 'no' | 'unknown', obtainedAt: string | null, source: string | null) => run('perm', () => call('setPermission', { id: c.id, channel, status, obtainedAt, source }));
  return (
    <section>
      <h3>Permission</h3>
      <ul className="perms">{(Object.keys(CH) as Channel[]).map(ch => {
        const p = c.permissions[ch];
        return <li key={ch} className={p.status}>
          <b>{CH[ch]}</b>
          <span>{p.status === 'yes' ? `Yes, ${showDay(p.obtainedAt)}: ${p.source}` : p.status === 'no' ? 'They said no' : 'Not recorded'}</span>
          <span className="row">{p.status !== 'yes' && <Button look="quiet" onClick={() => { setEdit(ch); setHow(''); setDate(today()); }}>They agreed</Button>}{p.status !== 'no' && <Button look="quiet" onClick={() => set(ch, 'no', today(), null)}>They said no</Button>}</span>
          {edit === ch && <form className="perm-form" onSubmit={async e => { e.preventDefault(); if (await set(ch, 'yes', date, how)) setEdit(null); }}>
            <Field label="When">{id => <input id={id} type="date" max={today()} value={date} onChange={e => setDate(e.target.value)} />}</Field><Field label="How they agreed">{id => <input id={id} autoFocus value={how} onChange={e => setHow(e.target.value)} placeholder="Sign-in sheet at the open house" />}</Field>
            <div className="row"><Button type="submit" disabled={!how.trim()}>Save</Button><Button look="quiet" onClick={() => setEdit(null)}>Cancel</Button></div></form>}
        </li>;
      })}</ul>
      <label className="pick"><Tick checked={c.optedOut} save={optedOut => run('limit', () => call('setLimits', { id: c.id, optedOut }))} /><span>Opted out of marketing</span></label>
      <label className="pick"><Tick checked={c.doNotContact} save={doNotContact => run('limit', () => call('setLimits', { id: c.id, doNotContact }))} /><span>Do not contact at all</span></label>
    </section>
  );
}
