import { useEffect, useState } from 'react';
import type { CostRow } from '../../core/money.ts';
import type { Feedback, NeedKind, Offer, OfferStatus, SellerPlan, Showing, Term, Verdict } from '../../core/sides.ts';
import type { Side } from '../../core/types.ts';
import { Button, Field } from '../components/bits.tsx';
import { Checklist } from '../components/Checklist.tsx';
import { DraftEditor } from '../components/DraftEditor.tsx';
import { call, clock, count, showDay, today, useAction, useApp, useCall } from '../lib.tsx';
import { Inline } from './People.tsx';

const NEED: Record<NeedKind, string> = { must: 'Has to have', nice: 'Would be nice', budget: 'Budget', commute: 'The drive', timing: 'Timing' };
const EXAMPLE: Record<NeedKind, string> = { must: 'Three bedrooms, one downstairs', nice: 'A covered patio', budget: 'Up to $425,000', commute: 'Under 20 minutes to work', timing: 'In by August' };
const VERDICT: Record<Verdict, string> = { '': 'Didn’t say', yes: 'Would offer', maybe: 'Maybe', no: 'Not for them' };
const OFFER: Record<OfferStatus, string> = { draft: 'Getting ready', open: 'Needs an answer', countered: 'Countered', accepted: 'Accepted', declined: 'Declined', withdrawn: 'Withdrawn' };
const TERM: Record<Term, string> = { earnest: 'Earnest money', option: 'Option fee and days', financing: 'How they’re paying', closing: 'Closing date', conditions: 'Conditions' };

export function Sides({ record }: { record: number | null }) {
  const { data } = useCall('contacts'), { go } = useApp(), [tab, setTab] = useState<Side>('buyer'), [id, setId] = useState(record);
  useEffect(() => { if (record) setId(record); }, [record]);
  const on = (s: Side) => (data ?? []).filter(c => c.role === s || c.role === 'both'), here = on(tab), other: Side = tab === 'buyer' ? 'seller' : 'buyer';
  // Someone opened from Today may be on the other side of the hall.
  useEffect(() => { if (data && id && !on(tab).some(c => c.id === id) && on(other).some(c => c.id === id)) setTab(other); }, [data, id]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return <div className="page" aria-busy="true" />;
  const who = here.find(c => c.id === id) ?? here[0];
  return (
    <div className="page split">
      <div className="split-list">
        <h1 tabIndex={-1}>Buyers & Sellers</h1>
        <div className="segments" role="group" aria-label="Show">{(['buyer', 'seller'] as const).map(s => <button type="button" key={s} aria-pressed={tab === s} onClick={() => setTab(s)}>{s === 'buyer' ? 'Buyers' : 'Sellers'}</button>)}</div>
        <ul className="list">{here.map(c => <li key={c.id}><button type="button" aria-current={c.id === who?.id || undefined} onClick={() => setId(c.id)}><b>{c.name}</b><span>{(tab === 'buyer' ? c.buyerStage : c.sellerStage) || (tab === 'buyer' ? 'Buying' : 'Selling')}</span></button></li>)}</ul>
      </div>
      <div className="split-detail">
        {!who ? <div className="empty"><p>No {tab}s yet. Mark someone as a {tab} in People and they’ll show up here.</p><Button onClick={() => go('people')}>Go to People</Button></div> : tab === 'buyer' ? <Buyer key={`b${who.id}`} id={who.id} /> : <Seller key={`s${who.id}`} id={who.id} />}
      </div>
    </div>
  );
}
const Head = ({ id, name, line }: { id: number; name: string; line: string }) => { const { go } = useApp(); return <div><h2 className="big">{name}</h2><p className="hint">{line} <button type="button" className="link" onClick={() => go('people', id)}>Open in People</button></p></div>; };

// ---- buyers
function Buyer({ id }: { id: number }) {
  const { data } = useCall('buyer', { id }), { run } = useAction();
  if (!data) return <div aria-busy="true" />;
  const { contact: c, needs, showings, summary, offers, costs } = data, first = c.name.split(' ')[0]!;
  return (
    <>
      <Head id={id} name={c.name} line="Buying." />
      <section>
        <h3>What {first} needs</h3>
        <p className="hint">Only what they told you about the home, the budget and the drive.</p>
        {needs.length > 0 && <dl className="needs">{(Object.keys(NEED) as NeedKind[]).filter(k => needs.some(n => n.kind === k)).map(k => <div key={k}><dt>{NEED[k]}</dt><dd><ul className="stated">{needs.filter(n => n.kind === k).map(n => <li key={n.id}>{n.need}<button type="button" aria-label={`Remove "${n.need}"`} onClick={() => run('need', () => call('deleteNeed', { id: n.id }))}>×</button></li>)}</ul></dd></div>)}</dl>}
        <AddNeed id={id} />
      </section>
      <section>
        <h3>Showings</h3>
        <Showings list={showings} buyer />
        <AddShowing owner={{ contactId: id }} />
      </section>
      {summary.total > 0 && <section><h3>What {first} has said so far</h3><Heard f={summary} buyer /></section>}
      <section>
        <h3>Offers</h3>
        <Offers offers={offers} costs={costs} side="buyer" />
        <AddOffer owner={{ contactId: id }} label="Address" placeholder="9 Birch Ln" />
      </section>
      {offers.filter(o => ['draft', 'open', 'countered'].includes(o.status)).map(o => <Checklist key={o.id} title={`Offer checklist, ${o.address}`} kind="offer" owner={{ offerId: o.id }} list={o.checklist} intro="What to have in place before an offer goes out." />)}
    </>
  );
}
function AddNeed({ id }: { id: number }) {
  const [kind, setKind] = useState<NeedKind>('must'), [need, setNeed] = useState(''), { busy, run } = useAction();
  return <form className="add-line need" onSubmit={async e => { e.preventDefault(); if (need.trim() && await run('add', () => call('addNeed', { contactId: id, kind, need }))) setNeed(''); }}><select aria-label="Kind of need" value={kind} onChange={e => setKind(e.target.value as NeedKind)}>{Object.entries(NEED).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select><input aria-label="What they need" placeholder={EXAMPLE[kind]} value={need} onChange={e => setNeed(e.target.value)} /><Button type="submit" busy={!!busy} disabled={!need.trim()}>Add</Button></form>;
}

// ---- showings, for both sides
type Owner = { contactId: number } | { propertyId: number };
function AddShowing({ owner }: { owner: Owner }) {
  const buyer = 'contactId' in owner, [f, setF] = useState({ what: '', date: '', time: '' }), { busy, run } = useAction();
  return (
    <form className="add-line showing" onSubmit={async e => { e.preventDefault(); if (await run('add', () => call('saveShowing', { ...owner, ...(buyer ? { address: f.what } : { shownBy: f.what }), date: f.date, time: f.time }))) setF({ what: '', date: f.date, time: '' }); }}>
      <input aria-label={buyer ? 'Address to see' : 'Agent showing it'} placeholder={buyer ? 'Address to see' : 'Agent showing it'} value={f.what} onChange={e => setF({ ...f, what: e.target.value })} /><input type="date" aria-label="Showing day" value={f.date} onChange={e => setF({ ...f, date: e.target.value })} /><input type="time" aria-label="Showing time" value={f.time} onChange={e => setF({ ...f, time: e.target.value })} />
      <Button type="submit" busy={!!busy} disabled={!f.date || (buyer && !f.what.trim())}>Add showing</Button>
    </form>
  );
}
function Showings({ list, buyer }: { list: Showing[]; buyer?: boolean }) {
  const [open, setOpen] = useState<number | null>(null), { run } = useAction();
  const planned = list.filter(s => s.status === 'planned').sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)), done = list.filter(s => s.status === 'done');
  if (!list.length) return <p className="hint">None yet.</p>;
  const row = (s: Showing) => {
    const name = (buyer ? s.address : s.shownBy) || 'Showing', due = s.status === 'planned' && !!s.date && s.date <= today();
    return (
      <li key={s.id}>
        <div className="showing-head"><div><b>{name}</b><span className={due && s.date! < today() ? 'late' : 'hint'}>{[showDay(s.date), clock(s.time)].filter(Boolean).join(', ')}{due && s.date! < today() && '. How did it go?'}</span></div>
          {s.status === 'done' && s.verdict && <span className={`state ${s.verdict === 'yes' ? 'ok' : 'wait'}`}>{VERDICT[s.verdict]}</span>}
          {open !== s.id && (due || s.status === 'done') && <Button look={due ? 'plain' : 'quiet'} onClick={() => setOpen(s.id)}>{due ? 'Add notes' : 'Edit'}<span className="sr"> for {name}</span></Button>}
          {s.status === 'planned' && open !== s.id && <button type="button" className="x" aria-label={`Cancel ${name}`} onClick={() => run('cancel', () => call('deleteShowing', { id: s.id }), 'Taken off.')}>×</button>}</div>
        {open === s.id ? <After s={s} buyer={buyer} done={() => setOpen(null)} /> : s.status === 'done' && <Notes s={s} />}
      </li>
    );
  };
  return <ul className="showings">{planned.map(row)}{done.map(row)}</ul>;
}
const Notes = ({ s }: { s: Showing }) => (s.liked || s.concerns || s.feedback ? <dl className="notes">{s.liked && <div><dt>Liked</dt><dd>{s.liked}</dd></div>}{s.concerns && <div><dt>Worried about</dt><dd>{s.concerns}</dd></div>}{s.feedback && <div><dt>Also</dt><dd>{s.feedback}</dd></div>}</dl> : null);
function After({ s, buyer, done }: { s: Showing; buyer?: boolean; done(): void }) {
  const [f, setF] = useState({ liked: s.liked, concerns: s.concerns, feedback: s.feedback, verdict: s.verdict }), { busy, run } = useAction();
  const text = (k: 'liked' | 'concerns' | 'feedback', label: string, placeholder: string) => <Field label={label}>{id => <input id={id} value={f[k]} placeholder={placeholder} onChange={e => setF({ ...f, [k]: e.target.value })} />}</Field>;
  return (
    <form className="ask" onSubmit={async e => { e.preventDefault(); if (await run('save', () => call('saveShowing', { id: s.id, ...f, status: 'done' }), 'Saved.')) done(); }}>
      {text('liked', 'What they liked', 'The yard')}{text('concerns', 'What worried them', 'Age of the roof')}{text('feedback', 'Anything else about the home', 'Wants to see it again in daylight')}
      <Field label="Where they landed">{id => <select id={id} value={f.verdict} onChange={e => setF({ ...f, verdict: e.target.value as Verdict })}>{(Object.keys(VERDICT) as Verdict[]).map(k => <option key={k} value={k}>{VERDICT[k]}</option>)}</select>}</Field>
      <div className="row wrap"><Button type="submit" look="main" busy={!!busy}>Save notes</Button><Button look="quiet" onClick={done}>Cancel</Button><span className="hint">{buyer ? 'It goes in their history too.' : 'Write about the home, not about who came.'}</span></div>
    </form>
  );
}
function Heard({ f, buyer }: { f: Feedback; buyer?: boolean }) {
  const { yes, maybe, no } = f.verdicts, col = (title: string, x: Feedback['liked']) => <div><h4>{title}</h4>{x.length ? <ul>{x.map((i, n) => <li key={n}>{i.text}{buyer && <span className="hint"> {i.where.split(',')[0]}</span>}</li>)}</ul> : <p className="hint">Nothing noted.</p>}</div>;
  return <div className="heard"><p>{count(f.total, 'showing')}. {[yes && `${yes} would offer`, maybe && `${maybe} maybe`, no && `${no} no`].filter(Boolean).join(', ') || 'No one has said yes or no'}.</p><div className="two">{col('Liked', f.liked)}{col('Worried about', f.concerns)}</div></div>;
}

// ---- offers
function AddOffer({ owner, label, placeholder }: { owner: Owner; label: string; placeholder: string }) {
  const [v, setV] = useState(''), { busy, run } = useAction();
  return <form className="add-line" onSubmit={async e => { e.preventDefault(); if (v.trim() && await run('add', () => call('saveOffer', { ...owner, ...('contactId' in owner ? { address: v } : { label: v }) }))) setV(''); }}><input aria-label={`New offer: ${label.toLowerCase()}`} placeholder={`New offer: ${placeholder}`} value={v} onChange={e => setV(e.target.value)} /><Button type="submit" busy={!!busy} disabled={!v.trim()}>Add offer</Button></form>;
}
function Cell({ value, label, save, placeholder, type = 'text' }: { value: string; label: string; save(v: string): Promise<boolean>; placeholder?: string; type?: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <input type={type} aria-label={label} value={v} placeholder={placeholder} onChange={e => setV(e.target.value)} onBlur={async () => { if (v.trim() !== value && !(await save(v.trim()))) setV(value); }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}
function Offers({ offers, costs, side }: { offers: Offer[]; costs: CostRow[]; side: Side }) {
  const { run } = useAction(), [removing, setRemoving] = useState<number | null>(null);
  if (!offers.length) return <p className="hint">{side === 'seller' ? 'Add each offer and compare them side by side.' : 'None yet.'}</p>;
  const name = (o: Offer) => (side === 'seller' ? o.label : o.address), save = (o: Offer, p: object) => run('offer', () => call('saveOffer', { id: o.id, ...p }));
  const row = (title: string, cell: (o: Offer) => React.ReactNode, cls = '') => <tr key={title} className={cls}><th scope="row">{title}</th>{offers.map(o => <td key={o.id}>{cell(o)}</td>)}</tr>;
  return (
    <>
      <div className="offers" role="region" aria-label="Offers side by side" tabIndex={0}><table>
        <thead><tr><td><span className="sr">Term</span></td>{offers.map(o => <th key={o.id} scope="col">{name(o)}</th>)}</tr></thead>
        <tbody>
          {row('Status', o => <select aria-label={`Status, ${name(o)}`} value={o.status} onChange={e => save(o, { status: e.target.value })}>{Object.entries(OFFER).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>)}
          {row('Answer due', o => <Cell type="date" label={`Answer due, ${name(o)}`} value={o.answerBy ?? ''} save={v => save(o, { answerBy: v })} />)}
          {row('Price', o => <Cell label={`Price, ${name(o)}`} placeholder="$" value={o.price} save={v => save(o, { price: v })} />)}
          {costs.map(c => row(c.label, o => { const m = o.math.rows.find(r => r.key === c.key)!; return <><Cell label={`${c.label}, ${name(o)}`} placeholder="Unknown" value={o.costs[c.key] ?? ''} save={v => save(o, { costs: { [c.key]: v } })} />{(o.costs[c.key] ?? '').includes('%') && <span className="hint">{m.amount ?? 'Needs a price'}</span>}</>; }))}
          {row(side === 'seller' ? 'Left for the seller' : 'Cash your buyer needs', o => <><b>{o.math.total ?? 'Unknown'}</b><span className="hint">{o.math.total && (o.math.unknown.length ? `Before ${count(o.math.unknown.length, 'unknown')}` : 'Every line filled in')}</span></>, 'total')}
          {(Object.keys(TERM) as Term[]).map(t => row(TERM[t], o => <Cell label={`${TERM[t]}, ${name(o)}`} value={o.terms[t] ?? ''} save={v => save(o, { terms: { [t]: v } })} />))}
          {row('Your notes', o => <Cell label={`Notes, ${name(o)}`} value={o.notes} save={notes => save(o, { notes })} />)}
          {row('Remove', o => (removing === o.id ? <span className="row wrap"><Button look="danger" onClick={() => run('del', () => call('deleteOffer', { id: o.id }))}>Delete</Button><Button look="quiet" onClick={() => setRemoving(null)}>Keep</Button></span> : <Button look="quiet" onClick={() => setRemoving(o.id)}>Remove<span className="sr"> {name(o)}</span></Button>))}
        </tbody></table></div>
      <p className="hint after-hint">{side === 'seller' ? 'The price less the costs you entered, before any loan payoff. An unknown cost isn’t counted as zero, so the real figure will probably be lower.' : 'Only the costs you entered. An unknown cost isn’t counted as zero. Earnest money and the option fee are listed, not added.'} It’s an estimate; the title company has the final figures.</p>
    </>
  );
}

// ---- sellers
function Seller({ id }: { id: number }) {
  const { data } = useCall('seller', { id }), { busy, run } = useAction(), { go } = useApp(), [pick, setPick] = useState('');
  if (!data) return <div aria-busy="true" />;
  const { contact: c, plan, agenda, questions, homes, unclaimed, drafts, costs } = data, first = c.name.split(' ')[0]!;
  const save = (patch: Partial<SellerPlan>) => run('plan', () => call('savePlan', { contactId: id, patch }));
  const answered = questions.filter(q => plan.answers[q]).length;
  return (
    <>
      <Head id={id} name={c.name} line="Selling." />
      <section>
        <h3>The appointment</h3>
        <div className="grid3"><Field label="Day">{f => <input id={f} type="date" value={plan.meetDate ?? ''} onChange={e => save({ meetDate: e.target.value || null })} />}</Field><Field label="Time">{f => <input id={f} type="time" value={plan.meetTime} onChange={e => save({ meetTime: e.target.value })} />}</Field><Inline label="Where" value={plan.place} placeholder="Their kitchen" save={place => save({ place })} /></div>
        <details><summary>Questions to ask ({answered} of {questions.length} answered)</summary><div className="questions-list">{questions.map(q => <Inline key={q} label={q} value={plan.answers[q] ?? ''} save={v => save({ answers: { [q]: v } })} />)}</div></details>
        <Price key={`${plan.price}|${plan.reasons}|${plan.points}`} plan={plan} save={save} write={() => run('points', () => call('pricePoints', { contactId: id }))} busy={busy === 'points'} />
      </section>
      <Checklist title="Appointment agenda" kind="appointment" owner={{ contactId: id }} list={agenda} intro="What to cover when you sit down with them." />
      {homes.map(h => (
        <section key={h.id} className="home">
          <div className="row wrap"><h3 className="home-name">{h.address}</h3><button type="button" className="link" onClick={() => go('listings', h.id)}>Open in Listings</button></div>
          <Checklist title="Listing launch" kind="launch" owner={{ propertyId: h.id }} list={h.launch} intro="From signed agreement to live listing." />
          <section><h3>Showings and what people said</h3><Showings list={h.showings} /><AddShowing owner={{ propertyId: h.id }} />{h.summary.total > 0 && <Heard f={h.summary} />}</section>
          <section><h3>Weekly update</h3><p className="hint">Written from the feedback since your last one. You read it, approve it and send it.</p>
            <div className="row wrap after-hint"><Button busy={busy === `w${h.id}`} onClick={() => run(`w${h.id}`, () => call('draftUpdate', { propertyId: h.id }))}>{busy === `w${h.id}` ? 'Writing…' : `Write ${first}’s update`}</Button><Button look="quiet" onClick={() => run('plain', () => call('draftUpdate', { propertyId: h.id, plain: true }))}>Just list the feedback</Button></div>
            {drafts.filter(d => d.propertyId === h.id).map(d => <DraftEditor key={d.id} draft={d} />)}</section>
          <section><h3>Offers side by side</h3><Offers offers={h.offers} costs={costs} side="seller" /><AddOffer owner={{ propertyId: h.id }} label="Name" placeholder="the buyer’s agent" /></section>
        </section>))}
      <section>
        <h3>{homes.length ? 'Another home of theirs' : 'Their home'}</h3>
        {unclaimed.length ? <form className="add-line" onSubmit={e => { e.preventDefault(); void run('home', () => call('updateListing', { propertyId: +pick, patch: { sellerId: id } })).then(ok => { if (ok) setPick(''); }); }}><select aria-label="Which home is theirs" value={pick} onChange={e => setPick(e.target.value)}><option value="">Pick a home from Listings</option>{unclaimed.map(p => <option key={p.id} value={p.id}>{p.address}</option>)}</select><Button type="submit" disabled={!pick}>This is {first}’s</Button></form>
          : <p className="hint">Add the home in <button type="button" className="link" onClick={() => go('listings')}>Listings</button> and connect it here for launch, showings and offers.</p>}
      </section>
    </>
  );
}
function Price({ plan, save, write, busy }: { plan: SellerPlan; save(p: Partial<SellerPlan>): void; write(): void; busy: boolean }) {
  const [reasons, setReasons] = useState(plan.reasons), [points, setPoints] = useState(plan.points);
  return (
    <details open={!!plan.price}><summary>The price you chose</summary>
      <Inline label="Price" value={plan.price} placeholder="$425,000" hint="Work it out in your MLS. This app never suggests one." save={price => save({ price })} />
      <Field label="Your reasons">{id => <textarea id={id} value={reasons} placeholder="New kitchen. Quiet street. Roof is from 2021." onChange={e => setReasons(e.target.value)} onBlur={() => { if (reasons.trim() !== plan.reasons) save({ reasons: reasons.trim() }); }} />}</Field>
      <Button busy={busy} disabled={!plan.price || !plan.reasons} onClick={write}>{busy ? 'Writing…' : 'Turn them into talking points'}</Button>
      <Field label="Talking points">{id => <textarea id={id} value={points} placeholder="One thing to say per line" onChange={e => setPoints(e.target.value)} onBlur={() => { if (points.trim() !== plan.points) save({ points: points.trim() }); }} />}</Field>
    </details>
  );
}
