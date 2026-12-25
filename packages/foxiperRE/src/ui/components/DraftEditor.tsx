import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { DraftView, Issue } from '../../core/types.ts';
import { call, count, DRAFT, showDay, useAction, useApp } from '../lib.tsx';
import { Button, Check, Field, Key, Lock } from './bits.tsx';

const AD = ['mls', 'caption', 'buyer_email', 'flyer', 'group_email'];
const SAVE_AFTER = 450, LEAD = 550;   // her strongest points go in the first 550 characters of an MLS description

export function DraftEditor({ draft, where }: { draft: DraftView; where?: string }) {
  const { go, say } = useApp(), { busy, run } = useAction();
  const [view, setView] = useState(draft), [body, setBody] = useState(draft.body), [subject, setSubject] = useState(draft.subject);
  const [removing, setRemoving] = useState(false), box = useRef<HTMLTextAreaElement>(null);
  const live = useRef({ body, subject }); live.current = { body, subject };
  const saved = useRef({ body: draft.body, subject: draft.subject });
  const dirty = body !== saved.current.body || subject !== saved.current.subject;

  // Something outside this card changed (a permission, a fact, Foxiper). Take it unless she's mid-sentence.
  useEffect(() => {
    if (live.current.body !== saved.current.body || live.current.subject !== saved.current.subject) return;
    saved.current = { body: draft.body, subject: draft.subject };
    setView(draft); setBody(draft.body); setSubject(draft.subject);
  }, [draft]);

  const save = async () => {
    const { body: b, subject: s } = live.current;
    if (b === saved.current.body && s === saved.current.subject) return;
    saved.current = { body: b, subject: s };
    const v = await call('updateDraft', { id: draft.id, patch: { body: b, subject: s } });
    if (live.current.body === b && live.current.subject === s) setView(v);
  };
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => save().catch(e => say(e.message, 'bad')), SAVE_AFTER);
    return () => clearTimeout(t);
  }, [body, subject]);                                                     // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { save().catch(() => {}); }, []);                  // eslint-disable-line react-hooks/exhaustive-deps

  const { blocks, warnings, summary } = view.check, approved = view.status === 'approved' && !dirty && !blocks.length;   // an opt-out can arrive after approval
  const ad = AD.includes(view.type), needsReview = blocks.some(b => b.code === 'review_needed');
  const others = blocks.filter(b => b.code !== 'review_needed');
  const act = (label: string, fn: () => Promise<DraftView | void>, done?: string) => run(label, async () => { await save(); const v = await fn(); if (v) setView(v); }, done);
  const copied = async (how: 'copyDraft' | 'copyAddresses' | 'emailDraft') => { await call(how, { id: draft.id }); setView(v => ({ ...v, usedAt: v.usedAt ?? new Date().toISOString() })); };
  const find = (q: string) => { const i = body.indexOf(q); if (i < 0) return; box.current?.focus(); box.current?.setSelectionRange(i, i + q.length); };

  return (
    <article className={`draft${approved ? ' approved' : ''}`} aria-label={`${DRAFT[view.type]}${where ? ` for ${where}` : ''}`}>
      <header>
        <div><h3>{DRAFT[view.type]}</h3>{where && <p className="hint">{where}</p>}</div>
        <span className={`state ${approved ? 'ok' : others.length ? 'bad' : 'wait'}`}>{approved ? <><Check />Approved</> : others.length ? `${count(others.length, 'thing')} to fix` : needsReview ? 'Needs the wording review' : 'Ready for you'}</span>
      </header>
      {(view.type === 'buyer_email' || view.type === 'follow_up_email' || view.type === 'group_email') && <Field label="Subject">{id => <input id={id} value={subject} onChange={e => setSubject(e.target.value)} maxLength={200} />}</Field>}
      <div className="paper-edit">
        <Marked text={body} issues={[...blocks, ...warnings]} />
        <textarea ref={box} aria-label={`${DRAFT[view.type]} text`} value={body} onChange={e => setBody(e.target.value)} spellCheck placeholder="Write it here." />
      </div>
      {view.type === 'mls' && <p className="hint">{count(body.length, 'character')}. {body.length > LEAD ? <>The first {LEAD} end at “…{body.slice(0, LEAD).trim().split(/\s+/).slice(-5).join(' ')}”. Put the strongest highlights before that.</> : `All of it fits in the first ${LEAD}, where the strongest highlights belong.`}</p>}
      {view.signature && <p className="signature"><span className="sr">Added by the app: </span>{view.signature}</p>}
      {view.contactId !== null && (
        <Field label="What this message is" hint="Marketing needs recorded permission. Answering something they asked about doesn’t, by email.">
          {(id, h) => <select id={id} aria-describedby={h} value={view.purpose} onChange={e => { const purpose = e.target.value as 'marketing' | 'service'; void act('purpose', () => call('updateDraft', { id: draft.id, patch: { purpose } })); }}>
            <option value="marketing">Marketing or staying in touch</option><option value="service">Answering something they asked about</option></select>}
        </Field>
      )}
      <div className="checks" aria-live="polite">
        {others.length + warnings.length > 0 && (
          <ul>{[...others.map(i => ({ i, bad: true })), ...warnings.map(i => ({ i, bad: false }))].map(({ i, bad }, n) => (
            <li key={`${i.code}${n}`} className={bad ? 'bad' : 'warn'}>
              <div><b className="sr">{bad ? 'Must fix: ' : 'Check: '}</b>{i.message} {i.fix && <span className="fix">{i.fix}</span>}</div>
              <Fix issue={i} view={view} find={find} go={go} confirm={() => act('confirm', () => call('updateDraft', { id: draft.id, patch: { confirmed: [...view.confirmed, i.quote!] } }))} />
            </li>))}</ul>
        )}
        {!others.length && !needsReview && <p className="clear">{summary}{ad && ' You still have the final say.'}</p>}
      </div>
      {view.type === 'group_email' && approved && <p className="hint">Goes to {count(view.recipients ?? 0, 'person', 'people')}, in Bcc so nobody sees the others.</p>}
      {approved && (view.contactId || view.groupId) && (view.sentAt ? <p className="confirmed"><Check />Sent {showDay(view.sentAt.slice(0, 10))}. It’s in their history.</p>
        : view.usedAt ? <div className="notice row wrap"><span>Did it go out?</span><Button busy={busy === 'sent'} onClick={() => act('sent', () => call('markSent', { id: draft.id }), 'Logged.')}>Yes, log it</Button></div> : null)}
      <footer>
        {approved ? (
          <span className="approved-by"><Key turned /> Approved by {view.approvedBy}</span>
        ) : needsReview ? (
          <Button look={others.length ? 'plain' : 'main'} busy={busy === 'review'} disabled={!body.trim()} onClick={() => act('review', () => call('reviewDraft', { id: draft.id }))}>{busy === 'review' ? 'Reading it…' : 'Run the wording review'}</Button>
        ) : (
          <Button look="main" className="with-key" disabled={others.length > 0 || dirty} busy={busy === 'approve'} onClick={() => act('approve', () => call('approveDraft', { id: draft.id, body }), 'Approved. You can copy it now.')}><Key turned={false} />Approve</Button>
        )}
        <Button disabled={!approved} busy={busy === 'copy'} onClick={() => act('copy', () => copied('copyDraft'), 'Copied.')}><Lock open={approved} />Copy</Button>
        {view.type === 'group_email' && <Button disabled={!approved} busy={busy === 'bcc'} onClick={() => act('bcc', () => copied('copyAddresses'), 'Addresses copied. Paste them in Bcc, not To.')}>Copy addresses</Button>}
        {(view.type === 'follow_up_email' || view.type === 'group_email') && <Button disabled={!approved} busy={busy === 'mail'} onClick={() => act('mail', () => copied('emailDraft'))}>Open in email</Button>}
        <span className="spacer" />
        {removing ? <><span className="hint">Delete this draft?</span><Button look="danger" onClick={() => run('delete', async () => { saved.current = live.current; await call('deleteDraft', { id: draft.id }); })}>Delete</Button><Button look="quiet" onClick={() => setRemoving(false)}>Keep</Button></>
          : <Button look="quiet" onClick={() => setRemoving(true)}>Delete</Button>}
      </footer>
    </article>
  );
}

function Fix({ issue: i, view, find, go, confirm }: { issue: Issue; view: DraftView; find(q: string): void; go: ReturnType<typeof useApp>['go']; confirm(): void }) {
  if (['broker_missing', 'broker_unconfirmed', 'license_name', 'mail_address', 'mls_limit', 'mls_broker_rule', 'mls_broker'].includes(i.code)) return <Button look="quiet" onClick={() => go('settings')}>Open Settings</Button>;
  if (['permission_unknown', 'channel_refused', 'opted_out', 'do_not_contact'].includes(i.code)) return <Button look="quiet" onClick={() => go('people', view.contactId)}>Open {view.contactName}</Button>;
  return <span className="fix-buttons">{i.quote && <Button look="quiet" onClick={() => find(i.quote!)}>Show me</Button>}{i.confirmable && <Button look="quiet" onClick={confirm}>{i.code === 'number' ? 'It’s right' : 'No claim here'}</Button>}</span>;
}

/** The same text, same type, sitting behind a see-through text box, so problem words can be coloured in. */
function Marked({ text, issues }: { text: string; issues: Issue[] }) {
  const parts = useMemo(() => {
    const spans = issues.filter(i => i.quote).flatMap(i => { const s = text.indexOf(i.quote!); return s < 0 ? [] : [{ s, e: s + i.quote!.length, soft: !!i.confirmable || i.code === 'number' || i.code === 'wording' }]; }).sort((a, b) => a.s - b.s || b.e - a.e);
    const out: { t: string; k?: 'hard' | 'soft' }[] = []; let at = 0;
    for (const x of spans) { if (x.s < at) continue; out.push({ t: text.slice(at, x.s) }, { t: text.slice(x.s, x.e), k: x.soft ? 'soft' : 'hard' }); at = x.e; }
    return [...out, { t: text.slice(at) }];
  }, [text, issues]);
  return <div className="marked" aria-hidden="true">{parts.map((p, i) => p.k ? <mark key={i} className={p.k}>{p.t}</mark> : <Fragment key={i}>{p.t}</Fragment>)}{'\n'}</div>;
}
