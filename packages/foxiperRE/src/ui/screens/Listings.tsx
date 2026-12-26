import { useEffect, useState } from 'react';
import type { AdType, Fact, FactSource, ListingStatus, PropertyDetail } from '../../core/types.ts';
import { Button, Dialog, Field, Tick } from '../components/bits.tsx';
import { Checklist } from '../components/Checklist.tsx';
import { DraftEditor } from '../components/DraftEditor.tsx';
import { call, count, DRAFT, useAction, useCall } from '../lib.tsx';
import { Inline } from './People.tsx';

const STATUS: Record<ListingStatus, string> = { prep: 'Getting ready', active: 'Active', pending: 'Pending', closed: 'Closed', withdrawn: 'Withdrawn' };
const SOURCE: Record<FactSource, string> = { seller: 'Seller told me', own_visit: 'I saw it', tax_record: 'Tax record', survey: 'Survey', document: 'Document', other: 'Other' };
const FORMATS: AdType[] = ['mls', 'caption', 'buyer_email', 'flyer'];
const STARTERS = ['Bedrooms', 'Bathrooms', 'Living area', 'Lot size', 'Year built', 'List price', 'Garage', 'Kitchen', 'Yard', 'Roof'];

export function Listings({ record }: { record: number | null }) {
  const { data } = useCall('properties'), [id, setId] = useState(record), [adding, setAdding] = useState(false);
  useEffect(() => { if (record) setId(record); }, [record]);
  useEffect(() => { if (!id && data?.length) setId(data[0]!.id); }, [data, id]);
  if (!data) return <div className="page" aria-busy="true" />;
  const has = data.some(p => p.id === id);
  return (
    <div className="page split">
      <div className="split-list">
        <h1 tabIndex={-1}>Listings</h1>
        <Button onClick={() => setAdding(true)}>Add a property</Button>
        <ul className="list">{data.map(p => <li key={p.id}><button type="button" aria-current={p.id === id || undefined} onClick={() => setId(p.id)}><b>{p.address}</b><span>{STATUS[p.listing.status]}, {count(p.facts.length, 'fact')}</span></button></li>)}</ul>
      </div>
      <div className="split-detail">{has ? <PropertyView key={id} id={id!} gone={() => setId(null)} /> : <p className="empty">Add a property and its facts once. I’ll write the MLS description, captions, buyer email and flyer from them.</p>}</div>
      {adding && <AddProperty close={() => setAdding(false)} done={p => { setAdding(false); setId(p.id); }} />}
    </div>
  );
}
function AddProperty({ close, done }: { close(): void; done(p: PropertyDetail): void }) {
  const [f, setF] = useState({ address: '', city: '', zip: '' }), { busy, run } = useAction();
  const inp = (k: keyof typeof f, label: string) => <Field label={label}>{id => <input id={id} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} />}</Field>;
  return <Dialog title="Add a property" onClose={close}><form onSubmit={e => { e.preventDefault(); void run('add', async () => done(await call('addProperty', f))); }}>{inp('address', 'Street address')}<div className="two">{inp('city', 'City')}{inp('zip', 'ZIP')}</div><footer><Button type="submit" look="main" busy={!!busy} disabled={!f.address.trim()}>Add property</Button></footer></form></Dialog>;
}

function PropertyView({ id, gone }: { id: number; gone(): void }) {
  const { data } = useCall('property', { id }), { busy, run } = useAction(), [pick, setPick] = useState<AdType[]>(['mls']), [removing, setRemoving] = useState(false);
  if (!data) return <div aria-busy="true" />;
  const { property: p, drafts, launch } = data, l = p.listing, ready = p.facts.filter(f => f.verified).length;
  const upd = (patch: Partial<typeof l>) => run('listing', () => call('updateListing', { propertyId: id, patch }));
  return (
    <>
      <h2 className="big">{p.address}</h2><p className="hint">{[p.city, p.zip].filter(Boolean).join(', ')}</p>
      <section>
        <h3>Facts</h3>
        <p className="hint">Copy is only written from facts you’ve checked. Don’t paste from the MLS; use the seller, a document or your own visit.</p>
        {p.facts.length > 0 && <table className="facts"><thead><tr><th>Fact</th><th>Detail</th><th>From</th><th>Checked</th><th><span className="sr">Remove</span></th></tr></thead><tbody>{p.facts.map(f => <FactRow key={f.id} f={f} />)}</tbody></table>}
        <NewFact propertyId={id} used={p.facts.map(f => f.label)} />
      </section>
      <section>
        <h3>Listing</h3>
        <div className="grid3">
          <Field label="Status">{fid => <select id={fid} value={l.status} onChange={e => upd({ status: e.target.value as ListingStatus })}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
          <Field label="Agreement ends">{fid => <input id={fid} type="date" value={l.agreementEnd ?? ''} onChange={e => upd({ agreementEnd: e.target.value || null })} />}</Field>
          <Field label="Closing date">{fid => <input id={fid} type="date" value={l.closingDate ?? ''} onChange={e => upd({ closingDate: e.target.value || null })} />}</Field>
        </div>
        <Inline label="Another broker’s listing?" value={l.otherBroker} placeholder="Leave blank if it’s yours" hint="Their name goes on every ad." save={v => upd({ otherBroker: v, otherBrokerPermission: false })} />
        {l.otherBroker && <label className="pick"><Tick checked={l.otherBrokerPermission} save={otherBrokerPermission => upd({ otherBrokerPermission })} /><span>{l.otherBroker} gave permission to advertise it</span></label>}
      </section>
      <section>
        <h3>Write the copy</h3>
        <div className="chips">{FORMATS.map(f => <label key={f}><input type="checkbox" checked={pick.includes(f)} onChange={() => setPick(pick.includes(f) ? pick.filter(x => x !== f) : [...pick, f])} /><span>{DRAFT[f]}</span></label>)}</div>
        <div className="row"><Button look="main" disabled={!pick.length || ready < 3} busy={busy === 'write'} onClick={() => run('write', () => call('draftListing', { propertyId: id, formats: pick }), 'Written and checked.')}>{busy === 'write' ? 'Writing…' : `Write ${count(pick.length, 'draft')}`}</Button>
          <Button look="quiet" disabled={pick.length !== 1} onClick={() => run('blank', () => call('blankDraft', { type: pick[0]!, purpose: 'marketing', contactId: null, propertyId: id }))}>Write it myself</Button></div>
        {ready < 3 && <p className="hint">Check at least three facts first. You have {ready}.</p>}
        {drafts.map(d => <DraftEditor key={d.id} draft={d} />)}
      </section>
      <Checklist title="Listing launch" kind="launch" owner={{ propertyId: id }} list={launch} intro="From signed agreement to live listing." />
      <p className="row end">{removing ? <><span>Delete {p.address}, its facts and drafts?</span><Button look="danger" onClick={async () => { if (await run('delete', () => call('deleteProperty', { id }), 'Deleted.')) gone(); }}>Delete</Button><Button look="quiet" onClick={() => setRemoving(false)}>Keep</Button></> : <Button look="quiet" onClick={() => setRemoving(true)}>Delete this property</Button>}</p>
    </>
  );
}

function FactRow({ f }: { f: Fact }) {
  const [v, setV] = useState(f.value), { run } = useAction();
  useEffect(() => setV(f.value), [f.value]);
  const save = (p: Partial<Fact>) => run('fact', () => call('saveFact', { ...f, ...p }));
  return (
    <tr>
      <th scope="row">{f.label}</th>
      <td><textarea rows={1} aria-label={f.label} value={v} onChange={e => setV(e.target.value)} onBlur={() => { if (v.trim() && v.trim() !== f.value) void save({ value: v }); else setV(f.value); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} /></td>
      <td><select aria-label={`Source of ${f.label}`} value={f.source} onChange={e => save({ source: e.target.value as FactSource })}>{Object.entries(SOURCE).map(([k, x]) => <option key={k} value={k}>{x}</option>)}</select></td>
      <td className="mid"><Tick aria-label={`I checked ${f.label}`} checked={f.verified} save={verified => save({ verified })} /></td>
      <td className="mid"><button type="button" className="x" aria-label={`Remove ${f.label}`} onClick={() => run('del', () => call('deleteFact', { id: f.id }))}>×</button></td>
    </tr>
  );
}
function NewFact({ propertyId, used }: { propertyId: number; used: string[] }) {
  const empty = { label: '', value: '', source: 'seller' as FactSource, verified: false }, [f, setF] = useState(empty), { busy, run } = useAction();
  const left = STARTERS.filter(s => !used.includes(s)).slice(0, 6);
  return (
    <form className="new-fact" onSubmit={async e => { e.preventDefault(); if (await run('add', () => call('saveFact', { ...f, propertyId, key: '' }))) { setF({ ...empty, source: f.source }); document.getElementById('fact-label')?.focus(); } }}>
      <input id="fact-label" aria-label="Fact name" placeholder="Bedrooms" value={f.label} onChange={e => setF({ ...f, label: e.target.value })} /><input id="fact-value" aria-label="Fact detail" placeholder="3" value={f.value} onChange={e => setF({ ...f, value: e.target.value })} />
      <select aria-label="Where this fact comes from" value={f.source} onChange={e => setF({ ...f, source: e.target.value as FactSource })}>{Object.entries(SOURCE).map(([k, x]) => <option key={k} value={k}>{x}</option>)}</select>
      <label className="pick"><input type="checkbox" checked={f.verified} onChange={e => setF({ ...f, verified: e.target.checked })} /><span>Checked</span></label>
      <Button type="submit" busy={!!busy} disabled={!f.label.trim() || !f.value.trim()}>Add</Button>
      {left.length > 0 && <div className="starters">{left.map(s => <button type="button" key={s} onClick={() => { setF({ ...f, label: s }); document.getElementById('fact-value')?.focus(); }}>{s}</button>)}</div>}
    </form>
  );
}
