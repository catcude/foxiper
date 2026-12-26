import { useEffect, useState } from 'react';
import type { Deadline, DeadlineInput, DealDetail, DealStatus, DocKind } from '../../core/deals.ts';
import type { Checklist as List } from '../../core/lists.ts';
import type { Side } from '../../core/types.ts';
import { Button, Check, Dialog, Field } from '../components/bits.tsx';
import { Checklist } from '../components/Checklist.tsx';
import { call, count, showDay, today, useAction, useApp, useCall } from '../lib.tsx';
import { Inline } from './People.tsx';

const STATUS: Record<DealStatus, string> = { open: 'Under contract', closed: 'Closed', ended: 'Fell through' };
const longDay = (d: string) => new Date(`${d}T12:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
/** Loaded only when she picks a file. It reads the text here, in the window; the file isn't copied. */
const pdfPages = async (f: File) => (await import('../../core/pdf.ts')).readPdf(new Uint8Array(await f.arrayBuffer()));

export function Deals({ record }: { record: number | null }) {
  const { data } = useCall('deals'), [id, setId] = useState(record), [adding, setAdding] = useState(false);
  useEffect(() => { if (record) setId(record); }, [record]);
  useEffect(() => { if (!id && data?.length) setId(data[0]!.id); }, [data, id]);
  if (!data) return <div className="page" aria-busy="true" />;
  const has = data.some(d => d.id === id);
  return (
    <div className="page split">
      <div className="split-list">
        <h1 tabIndex={-1}>Deals</h1>
        <Button onClick={() => setAdding(true)}>Add a deal</Button>
        <ul className="list">{data.map(d => <li key={d.id}><button type="button" aria-current={d.id === id || undefined} onClick={() => setId(d.id)}><b>{d.name}</b><span>{d.status !== 'open' ? STATUS[d.status] : d.waiting ? `${d.waiting} to check` : d.next ? `${d.next.label}, ${showDay(d.next.date)}` : 'No dates yet'}</span></button></li>)}</ul>
      </div>
      <div className="split-detail">
        {has ? <DealView key={id} id={id!} gone={() => setId(null)} /> : <div className="empty wide-empty"><p>When a contract is signed, bring it here. I’ll list every date in it with its page, and you confirm each one before it counts.</p><p>The file is read on this Mac and never goes online.</p></div>}
      </div>
      {adding && <NewDeal close={() => setAdding(false)} done={n => { setAdding(false); setId(n); }} />}
    </div>
  );
}

function NewDeal({ close, done }: { close(): void; done(id: number): void }) {
  const { data: people } = useCall('contacts'), { busy, run } = useAction();
  const [side, setSide] = useState<Side | ''>(''), [contactId, setContact] = useState(''), [name, setName] = useState(''), [file, setFile] = useState<File | null>(null);
  const go = () => run('go', async () => {
    const who = contactId ? +contactId : null;
    if (!file) return done(await call('addDeal', { name, side: side as Side, contactId: who }));
    const r = await call('addDocument', { dealId: null, name, side: side as Side, contactId: who, kind: 'contract', fileName: file.name, pages: await pdfPages(file) });
    done(r.dealId);
  });
  return (
    <Dialog title="Add a deal" onClose={close}>
      <form onSubmit={e => { e.preventDefault(); void go(); }}>
        <div className="two">
          <Field label="You represent the">{id => <select id={id} value={side} onChange={e => setSide(e.target.value as Side)}><option value="">Pick one</option><option value="buyer">Buyer</option><option value="seller">Seller</option></select>}</Field>
          <Field label="Your client">{id => <select id={id} value={contactId} onChange={e => setContact(e.target.value)}><option value="">Not in People yet</option>{(people ?? []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}</Field>
        </div>
        <Field label="Signed contract, as a PDF" hint="Read on this Mac. I keep the names, the dates and the sentences around them, not the file.">{(id, h) => <input id={id} aria-describedby={h} type="file" accept=".pdf,application/pdf" onChange={e => setFile(e.target.files?.[0] ?? null)} />}</Field>
        <Field label="Property address" hint={file ? 'Leave blank to use the one in the contract.' : 'No PDF? Type the address and add the dates by hand.'}>{(id, h) => <input id={id} aria-describedby={h} value={name} onChange={e => setName(e.target.value)} />}</Field>
        <footer><Button type="submit" look="main" busy={busy === 'go'} disabled={!side || (!file && !name.trim())}>{busy === 'go' && file ? 'Reading…' : file ? 'Read the contract' : 'Add the deal'}</Button>{busy === 'go' && file && <span className="hint" role="status">Finding every date, then sorting them. This can take a few minutes.</span>}</footer>
      </form>
    </Dialog>
  );
}

function DealView({ id, gone }: { id: number; gone(): void }) {
  const { data } = useCall('deal', { id }), { busy, run } = useAction(), { go } = useApp();
  const [open, setOpen] = useState<number | null>(null), [byHand, setByHand] = useState(false), [editing, setEditing] = useState<number | null>(null), [removing, setRemoving] = useState(false);
  if (!data) return <div aria-busy="true" />;
  const { deal, deadlines, mentions, documents, parties } = data as DealDetail & { checklist: List | null };
  const counted = new Set(deadlines.map(d => d.triggerId)), fresh = deadlines.filter(d => !d.confirmedAt).sort((a, b) => +counted.has(b.id) - +counted.has(a.id) || (a.date ?? '9').localeCompare(b.date ?? '9') || a.id - b.id), moves = deadlines.filter(d => d.confirmedAt && d.pendingDate);
  const sure = deadlines.filter(d => d.confirmedAt).sort((a, b) => a.date!.localeCompare(b.date!)), unread = documents.flatMap(d => d.unreadable.filter(u => !u.checked).map(u => ({ ...u, doc: d }))), names = parties.length > 0 && parties.some(p => !p.confirmed);
  const waiting = fresh.length + moves.length + unread.length + +names, current = fresh.find(d => d.id === open) ?? fresh[0];
  const patch = (p: Parameters<typeof upd>[0]) => upd(p), upd = (p: { name?: string; side?: Side; status?: DealStatus; skipDays?: string[] }) => run('deal', () => call('updateDeal', { id, patch: p }));
  return (
    <>
      <div className="person-head">
        <div><h2 className="big">{deal.name}</h2><p className="hint">You represent the {deal.side ?? 'client'}{deal.contactName && <>, <button type="button" className="link" onClick={() => go('people', deal.contactId)}>{deal.contactName}</button></>}</p></div>
        <Field label="Status">{f => <select id={f} value={deal.status} onChange={e => patch({ status: e.target.value as DealStatus })}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
      </div>

      {waiting > 0 && <section>
        <h3>To check ({waiting})</h3>
        <p className="hint">Compare each one with the contract. Nothing here is on Today until you confirm it.</p>
        {documents.filter(d => d.notice).map(d => <p key={d.id} className="notice">{d.notice}</p>)}
        {unread.map(u => <div key={`${u.doc.id}-${u.page}`} className="notice row wrap unread"><span><b>I couldn’t read page {u.page} of {u.doc.fileName}.</b> {u.why} Read that page yourself and add any dates on it by hand.</span><Button onClick={() => run('page', () => call('markPageRead', { documentId: u.doc.id, page: u.page, checked: true }))}>I read page {u.page}</Button></div>)}
        {names && <Parties data={data} />}
        {moves.map(d => <div key={d.id} className="date-card">
          <h4>{d.label} would move</h4>
          <div className="compare" role="group" aria-label="Old and new"><div><span className="hint">Now</span><b>{longDay(d.date!)}</b></div><div><span className="hint">New</span><b>{longDay(d.pendingDate!)}</b></div></div>
          <p className="hint">{ruleText(d, deadlines)}. {d.trigger && 'That date or the days you skip changed.'} {d.weekend && `The new day is a ${d.weekend}.`}</p>
          <footer><Button look="main" busy={busy === `move${d.id}`} onClick={() => run(`move${d.id}`, () => call('acceptMove', { id: d.id, seen: d.pendingDate! }), 'Moved.')}>Yes, move it</Button><Button look="quiet" onClick={() => setEditing(d.id)}>Change how it’s counted</Button></footer>
        </div>)}
        {fresh.map(d => d === current ? <DateCard key={d.id} d={d} data={data} done={() => setOpen(o => (o === d.id ? null : o))} />
          : <button type="button" key={d.id} className="date-line" onClick={() => setOpen(d.id)}><b>{d.label || 'Needs a name'}</b><span className="hint">{d.page ? `Page ${d.page}` : 'No page found'}</span><span>{d.date ? showDay(d.date) : 'No date yet'}</span></button>)}
      </section>}

      <section>
        <h3>Timeline</h3>
        {sure.length ? <ul className="tasks timeline">{sure.map(d => editing === d.id ? <li key={d.id} className="editing"><DateCard d={d} data={data} done={() => setEditing(null)} cancel={() => setEditing(null)} /></li> : (
          <li key={d.id} className={d.role === 'event' || d.doneAt ? 'past' : ''}>
            {d.role === 'event' ? <span className="dot" aria-hidden="true" /> : <button type="button" className={d.doneAt ? 'tick on' : 'tick'} aria-label={d.doneAt ? `Not done after all: ${d.label}` : `Done: ${d.label}`} onClick={() => run('done', () => call('dateDone', { id: d.id, done: !d.doneAt }))}><Check /></button>}
            <div><b>{d.label}</b><span className="hint">{[ruleText(d, deadlines), d.page && `page ${d.page}`, d.time].filter(Boolean).join(' · ')}</span></div>
            <span className={!d.doneAt && d.role !== 'event' && d.date! < today() ? 'when late' : 'when'}>{showDay(d.date)}{d.doneAt && <span className="sr">, done</span>}</span>
            <Button look="quiet" onClick={() => setEditing(d.id)}>Change<span className="sr"> {d.label}</span></Button>
          </li>))}</ul> : <p className="hint">Confirmed dates line up here, and the ones coming soon show on Today.</p>}
        {byHand ? <DateCard d={null} data={data} done={() => setByHand(false)} cancel={() => setByHand(false)} /> : <Button onClick={() => setByHand(true)}>Add a date by hand</Button>}
        <p className="hint after-hint">I can miss a date. Keep tracking deadlines your usual way until you’ve compared several deals here with the real contracts.</p>
      </section>

      {mentions.length > 0 && <section>
        <details open={!deadlines.length}><summary>Other dates I found ({mentions.length})</summary>
          <p className="hint after-hint">I didn’t think these were deadlines. Skim them, because I can be wrong.</p>
          <ul className="mentions">{mentions.map(d => <li key={d.id}><div><span className="hint">Page {d.page}</span><Clause d={d} /></div><Button look="quiet" onClick={async () => { if (await run('use', () => call('setDateState', { id: d.id, state: 'open' }))) setOpen(d.id); }}>This is a deadline<span className="sr"> ({d.words}, page {d.page})</span></Button></li>)}</ul>
        </details></section>}

      <Checklist title="Contract to close" kind={deal.side === 'seller' ? 'contract_seller' : 'contract_buyer'} owner={{ dealId: id }} list={data.checklist} intro={`What usually happens between a signed contract and closing, for ${deal.side === 'seller' ? 'your seller' : 'your buyer'}. Change it to fit how you work.`} />

      <section>
        <h3>Papers</h3>
        {documents.length > 0 && <ul className="papers">{documents.map(d => <li key={d.id}><b>{d.fileName}</b><span className="hint">{d.kind === 'amendment' ? 'Amendment' : 'Contract'}, {count(d.pages, 'page')}, added {showDay(d.addedAt.slice(0, 10)).toLowerCase() === 'today' ? 'today' : showDay(d.addedAt.slice(0, 10))}{d.unreadable.length > 0 && `. Couldn’t read page ${d.unreadable.map(u => u.page).join(', ')}`}</span></li>)}</ul>}
        <AddPaper id={id} kind={documents.length ? 'amendment' : 'contract'} />
      </section>
      <SkipDays days={deal.skipDays} save={skipDays => patch({ skipDays })} />
      <details><summary>Deal details</summary><Inline label="Property" value={deal.name} save={name => patch({ name })} /><Field label="You represent the">{f => <select id={f} value={deal.side ?? ''} onChange={e => patch({ side: e.target.value as Side })}>{!deal.side && <option value="">Pick one</option>}<option value="buyer">Buyer</option><option value="seller">Seller</option></select>}</Field>
        {data.replaced.length > 0 && <><h4>Dates an amendment replaced</h4><ul className="papers">{data.replaced.map(d => <li key={d.id}><b>{d.label}</b><span className="hint">{d.date && longDay(d.date)}{d.page && `, page ${d.page}`}</span></li>)}</ul></>}
        {data.dropped.length > 0 && <><h4>Set aside by you</h4><ul className="mentions">{data.dropped.map(d => <li key={d.id}><div><span className="hint">{d.label || `Page ${d.page}`}</span><Clause d={d} /></div><Button look="quiet" onClick={() => run('back', () => call('setDateState', { id: d.id, state: 'open' }))}>Bring it back</Button></li>)}</ul></>}
      </details>
      <p className="row end">{removing ? <><span>Delete this deal, its dates and its checklist?</span><Button look="danger" onClick={async () => { if (await run('delete', () => call('deleteDeal', { id }), 'Deleted.')) gone(); }}>Delete</Button><Button look="quiet" onClick={() => setRemoving(false)}>Keep</Button></> : <Button look="quiet" onClick={() => setRemoving(true)}>Delete this deal</Button>}</p>
    </>
  );
}

function ruleText(d: Deadline, all: Deadline[]): string {
  if (d.rule === 'fixed') return d.role === 'event' ? 'Starting point' : 'Set date';
  const from = all.find(x => x.id === d.triggerId)?.label ?? d.trigger;
  return `${count(d.days ?? 0, d.rule === 'business' ? 'business day' : 'day')} ${d.direction} ${from ? `${from[0]!.toLowerCase()}${from.slice(1)}` : 'a date'}${d.moveWeekend ? ', moved off weekends' : ''}`;
}
/** The contract's own words, with the date or count picked out. */
function Clause({ d }: { d: Deadline }) {
  if (!d.clause) return null;
  const at = d.clause.indexOf(d.words);
  return <blockquote>{at < 0 || !d.words ? d.clause : <>{d.clause.slice(0, at)}<b className="found">{d.words}</b>{d.clause.slice(at + d.words.length)}</>}</blockquote>;
}

/** One date to agree to: its name, where it came from, how it's counted, and the day that gives. */
function DateCard({ d, data, done, cancel }: { d: Deadline | null; data: DealDetail; done(): void; cancel?(): void }) {
  const { deal, deadlines, documents } = data, { busy, run } = useAction();
  const phrase = d?.trigger ? d.trigger[0]!.toUpperCase() + d.trigger.slice(1) : '';
  const [f, setF] = useState<DeadlineInput>(() => ({ label: d?.label ?? '', role: d?.role ?? 'deadline', rule: d?.rule ?? 'fixed', date: d?.rule === 'fixed' || !d ? d?.date ?? null : null, time: d?.time ?? '', days: d?.days ?? null, direction: d?.direction ?? 'after', moveWeekend: d?.moveWeekend ?? false, triggerId: d?.triggerId ?? null, replacesId: d?.replacesId ?? null }));
  const [other, setOther] = useState({ on: !!d && d.rule !== 'fixed' && !d.triggerId && !!phrase, label: phrase.slice(0, 80), date: '' }), [seen, setSeen] = useState<{ date: string | null; weekend: string | null; waitingFor: string | null } | null>(null);
  const set = (x: Partial<DeadlineInput>) => setF(o => ({ ...o, ...x }));
  const starts = deadlines.filter(x => x.id !== d?.id && (x.date || x.role === 'event')), old = f.replacesId ? deadlines.find(x => x.id === f.replacesId) ?? data.replaced.find(x => x.id === f.replacesId) : null;
  const fromOther = f.rule !== 'fixed' && other.on, how = f.rule === 'fixed' ? 'fixed' : f.direction;
  const key = JSON.stringify([f, deadlines.map(x => [x.id, x.date, x.confirmedAt]), deal.skipDays]);
  useEffect(() => {
    let live = true;
    if (fromOther) { setSeen(null); return; }
    call('previewDate', { dealId: deal.id, input: f }).then(p => { if (live) setSeen(p); }).catch(() => { if (live) setSeen(null); });
    return () => { live = false; };
  }, [key, fromOther]);                                                       // eslint-disable-line react-hooks/exhaustive-deps
  const doc = documents.find(x => x.id === d?.documentId), amended = doc?.kind === 'amendment' || !!d?.replacesId, weekendRule = documents.flatMap(x => x.weekend)[0];
  const confirm = () => run('ok', async () => { await call('confirmDate', { dealId: deal.id, id: d?.id ?? null, input: f, seen: seen!.date }); done(); }, f.role === 'event' ? 'Confirmed.' : 'Confirmed. It’s on the timeline.');
  // The starting date is its own fact, so she confirms that first and then sees where the count lands.
  const start = () => run('start', async () => { const triggerId = await call('confirmDate', { dealId: deal.id, id: null, input: { label: other.label, role: 'event', rule: 'fixed', date: other.date }, seen: other.date }); setOther({ ...other, on: false }); set({ triggerId }); });
  return (
    <div className="date-card" role="group" aria-label={d ? d.label || 'A date to check' : 'A date you add'}>
      {d && <><p className="hint where">{d.page ? <>Page {d.page}{doc && ` of ${doc.fileName}`}</> : 'Not found in the contract'}</p>{!old && <Clause d={d} />}{d.caution && <p className="notice">{d.caution}</p>}</>}
      {old && <div className="compare" role="group" aria-label="Old and new"><div><span className="hint">Now{old.page && `, page ${old.page}`}</span><b>{old.date ? longDay(old.date) : 'No date'}</b><Clause d={old} /></div><div><span className="hint">{amended ? 'Amendment' : 'New'}{d?.page && `, page ${d.page}`}</span><b>{seen?.date ? longDay(seen.date) : 'No date'}</b>{d && <Clause d={d} />}</div></div>}
      <div className="date-fields">
        <Field label="What it is">{id => <input id={id} value={f.label} maxLength={80} placeholder="Option period ends" onChange={e => set({ label: e.target.value })} />}</Field>
        <Field label="How it’s set">{id => <select id={id} value={how} onChange={e => { const v = e.target.value; set(v === 'fixed' ? { rule: 'fixed' } : { rule: f.rule === 'fixed' ? 'calendar' : f.rule, direction: v as 'after' | 'before', moveWeekend: v === 'after' && !!f.moveWeekend }); }}><option value="fixed">A set date</option><option value="after">Days after another date</option><option value="before">Days before another date</option></select>}</Field>
        {f.rule === 'fixed' ? <Field label="Date">{id => <input id={id} type="date" value={f.date ?? ''} onChange={e => set({ date: e.target.value || null })} />}</Field> : <>
          <Field label="Number of days">{id => <input id={id} type="number" min={0} max={999} value={f.days ?? ''} onChange={e => set({ days: e.target.value === '' ? null : Math.round(+e.target.value) })} />}</Field>
          <Field label="Counted as">{id => <select id={id} value={f.rule} onChange={e => set({ rule: e.target.value as DeadlineInput['rule'] })}><option value="calendar">Every day</option><option value="business">Business days, Monday to Friday</option></select>}</Field>
          <Field label="Counting from">{id => <select id={id} value={other.on ? 'other' : f.triggerId ?? ''} onChange={e => { const v = e.target.value; setOther({ ...other, on: v === 'other' }); set({ triggerId: v && v !== 'other' ? +v : null }); }}><option value="">Pick a date</option>{starts.map(x => <option key={x.id} value={x.id}>{x.label}{x.date ? `, ${showDay(x.date)}` : ''}</option>)}<option value="other">Something else…</option></select>}</Field>
        </>}
        <Field label="Time, if there is one">{id => <input id={id} value={f.time ?? ''} maxLength={20} placeholder="5:00 p.m." onChange={e => set({ time: e.target.value })} />}</Field>
        {amended && <Field label="Does it replace a date?">{id => <select id={id} value={f.replacesId ?? ''} onChange={e => set({ replacesId: e.target.value ? +e.target.value : null })}><option value="">No, it’s new</option>{old && !deadlines.some(x => x.id === old.id) && <option value={old.id}>{old.label}</option>}{deadlines.filter(x => x.id !== d?.id && x.documentId !== d?.documentId).map(x => <option key={x.id} value={x.id}>{x.label}{x.date ? `, ${showDay(x.date)}` : ''}</option>)}</select>}</Field>}
      </div>
      {fromOther && <div className="ask"><p>When did this happen? Leave it for later if it hasn’t yet.</p><div className="date-fields"><Field label="What happened">{id => <input id={id} value={other.label} maxLength={80} onChange={e => setOther({ ...other, label: e.target.value })} />}</Field><Field label="On">{id => <input id={id} type="date" value={other.date} onChange={e => setOther({ ...other, date: e.target.value })} />}</Field></div><Button disabled={!other.label.trim() || !other.date} busy={busy === 'start'} onClick={start}>Use this date</Button></div>}
      {f.rule !== 'fixed' && f.direction === 'after' && <label className="pick"><input type="checkbox" checked={!!f.moveWeekend} onChange={e => set({ moveWeekend: e.target.checked })} /><span>If it lands on a weekend or a day I skip, move it to the next working day<small>{weekendRule ? <>Page {weekendRule.page} says: “{weekendRule.clause}”</> : 'Tick this only if the contract says so.'}</small></span></label>}
      <p className="lands" aria-live="polite">{seen?.date ? <>{f.rule === 'fixed' ? '' : 'Lands on '}<b>{longDay(seen.date)}</b>{seen.weekend && <span className="hint"> That’s a {seen.weekend}. Check what the contract says about weekends.</span>}{seen.waitingFor && <span className="hint"> Confirm “{seen.waitingFor}” first.</span>}</> : 'No date yet.'}</p>
      <footer>
        <Button look="main" busy={busy === 'ok'} disabled={!f.label.trim() || !seen?.date || !!seen.waitingFor} onClick={confirm}>{d?.confirmedAt ? 'Save and confirm' : 'Yes, that’s right'}</Button>
        {cancel && <Button look="quiet" onClick={cancel}>Cancel</Button>}
        <span className="spacer" />
        {d && (d.confirmedAt ? <Button look="quiet" onClick={() => run('drop', async () => { await call('setDateState', { id: d.id, state: 'dropped' }); done(); })}>Remove from the timeline</Button> : <Button look="quiet" onClick={() => run('drop', async () => { await call('setDateState', { id: d.id, state: d.clause ? 'mention' : 'dropped' }); done(); })}>Not a deadline</Button>)}
      </footer>
    </div>
  );
}

function Parties({ data }: { data: DealDetail }) {
  const [list, setList] = useState(data.parties), { busy, run } = useAction();
  return (
    <div className="date-card">
      <h4>Who’s in the deal</h4>
      {list.map((p, i) => <Field key={p.id} label={p.role === 'buyer' ? 'Buyer' : 'Seller'} hint={p.page && <>Page {p.page}: “{p.clause}”</>}>{(id, h) => <input id={id} aria-describedby={h} value={p.name} onChange={e => setList(list.map((x, n) => (n === i ? { ...x, name: e.target.value } : x)))} />}</Field>)}
      <footer><Button look="main" busy={!!busy} onClick={() => run('names', () => call('saveParties', { dealId: data.deal.id, parties: list }))}>These names are right</Button></footer>
    </div>
  );
}
function AddPaper({ id, kind }: { id: number; kind: DocKind }) {
  const [file, setFile] = useState<File | null>(null), [k, setK] = useState(kind), { busy, run } = useAction();
  useEffect(() => setK(kind), [kind]);
  return (
    <form onSubmit={e => { e.preventDefault(); void run('read', async () => { await call('addDocument', { dealId: id, kind: k, fileName: file!.name, pages: await pdfPages(file!) }); setFile(null); (e.target as HTMLFormElement).reset(); }, 'Read. Check the dates above.'); }}>
      <div className="two"><Field label="Add a PDF">{f => <input id={f} type="file" accept=".pdf,application/pdf" onChange={e => setFile(e.target.files?.[0] ?? null)} />}</Field>
        <Field label="It’s">{f => <select id={f} value={k} onChange={e => setK(e.target.value as DocKind)}><option value="amendment">An amendment</option><option value="contract">The contract or an addendum</option></select>}</Field></div>
      <Button type="submit" busy={!!busy} disabled={!file}>{busy ? 'Reading…' : 'Read it'}</Button>
    </form>
  );
}
function SkipDays({ days, save }: { days: string[]; save(d: string[]): void }) {
  const [d, setD] = useState('');
  return (
    <details><summary>Holidays to skip{days.length > 0 && ` (${days.length})`}</summary>
      <p className="hint after-hint">I don’t know any holidays. Add the ones your contract doesn’t count, and business days and weekend moves will skip them.</p>
      {days.length > 0 && <ul className="stated">{days.map(x => <li key={x}>{showDay(x)}<button type="button" aria-label={`Remove ${showDay(x)}`} onClick={() => save(days.filter(y => y !== x))}>×</button></li>)}</ul>}
      <form className="row after-hint" onSubmit={e => { e.preventDefault(); if (d) { save([...days, d]); setD(''); } }}><input type="date" className="short-date" aria-label="Holiday to skip" value={d} onChange={e => setD(e.target.value)} /><Button type="submit" disabled={!d}>Skip this day</Button></form>
    </details>
  );
}
