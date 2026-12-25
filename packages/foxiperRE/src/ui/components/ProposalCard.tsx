import { useState } from 'react';
import type { Proposal, Side, TaskKind } from '../../core/types.ts';
import { call, KIND, showDay, useAction, useApp } from '../lib.tsx';
import { Button } from './bits.tsx';

/** One note, taken apart into cards. Nothing is saved until she presses the button at the bottom. */
export function ProposalCard({ proposal, fixedContact, onDone }: { proposal: Proposal; fixedContact?: boolean; onDone(): void }) {
  const { go, say } = useApp(), { busy, run } = useAction();
  const [p, setP] = useState(proposal), [who, setWho] = useState<string>(proposal.contactId ? String(proposal.contactId) : proposal.matches.length ? '' : proposal.personName ? 'new' : 'none');
  const [name, setName] = useState((proposal.personName ?? '').replace(/^the /i, '')), [reply, setReply] = useState(!!proposal.followUp);
  const set = (x: Partial<Proposal>) => setP(o => ({ ...o, ...x }));
  const task = (i: number, x: object) => set({ tasks: p.tasks.map((t, n) => (n === i ? { ...t, ...x } : t)) });
  const ask = !fixedContact && !proposal.contactId && proposal.matches.length > 0;

  const save = () => run('save', async () => {
    const r = await call('accept', { proposal: p, contactId: who && !isNaN(+who) ? +who : null, newContactName: who === 'new' ? name : null });
    onDone();
    say(r.tasks ? 'Saved.' : 'Saved to their history.');
    if (reply && p.followUp && r.contactId) {
      say('Saved. Writing the follow-up now.');
      go('people', r.contactId);
      await call('draftFollowUp', { contactId: r.contactId, goal: p.followUp.goal, channel: p.followUp.channel, purpose: 'marketing', side: p.side });
    }
  });

  return (
    <section className="proposal" aria-label="What I got from your note">
      {p.notice && <p className="notice">{p.notice}</p>}
      {p.removed.length > 0 && <p className="notice">I left out {p.removed.join(' and ')}. This app never keeps that about anyone.</p>}
      <div className="slips">
        {!fixedContact && (
          <fieldset className={`slip${ask && !who ? ' asks' : ''}`}>
            <legend>{ask ? 'Which one do you mean?' : 'Who it’s about'}</legend>
            {p.matches.map(m => <label key={m.id} className="pick"><input type="radio" name={`who${p.id}`} checked={who === String(m.id)} onChange={() => setWho(String(m.id))} /><span><b>{m.name}</b><small>{m.hint}</small></span></label>)}
            <label className="pick"><input type="radio" name={`who${p.id}`} checked={who === 'new'} onChange={() => setWho('new')} /><span>Someone new</span></label>
            {who === 'new' && <input aria-label="Their name" placeholder="Full name" value={name} onChange={e => setName(e.target.value)} />}
            {!p.matches.length && <label className="pick"><input type="radio" name={`who${p.id}`} checked={who === 'none'} onChange={() => setWho('none')} /><span>Nobody, just tasks</span></label>}
          </fieldset>
        )}
        {who !== 'none' && (
          <div className="slip">
            <h3>What happened</h3>
            <textarea aria-label="Summary" value={p.summary} placeholder="A sentence or two for their history" onChange={e => set({ summary: e.target.value })} />
            {p.stated.length > 0 && <ul className="stated" aria-label="What they said">{p.stated.map((s, i) => <li key={i}>{s}<button type="button" aria-label={`Remove "${s}"`} onClick={() => set({ stated: p.stated.filter((_, n) => n !== i) })}>×</button></li>)}</ul>}
            <label className="inline">Their side <select value={p.side ?? ''} onChange={e => set({ side: (e.target.value || null) as Side | null })}><option value="">Not sure</option><option value="buyer">Buying</option><option value="seller">Selling</option></select></label>
          </div>
        )}
        {p.tasks.map((t, i) => (
          <div className="slip" key={i}>
            <h3>Task</h3>
            <input aria-label="Task" value={t.title} onChange={e => task(i, { title: e.target.value })} />
            <div className="two">
              <label className="inline">Due <input type="date" value={t.due ?? ''} onChange={e => task(i, { due: e.target.value || null })} /></label>
              <label className="inline">Type <select value={t.kind} onChange={e => task(i, { kind: e.target.value as TaskKind })}>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            </div>
            <p className="hint">{t.duePhrase ? `You wrote "${t.duePhrase}", so ${t.due ? showDay(t.due) : 'pick a date'}.` : 'Your note didn’t give a date.'} <button type="button" className="link" onClick={() => set({ tasks: p.tasks.filter((_, n) => n !== i) })}>Remove</button></p>
          </div>
        ))}
        {p.followUp && who !== 'none' && (
          <div className={`slip${reply ? '' : ' off'}`}>
            <h3>Follow-up</h3>
            <label className="pick"><input type="checkbox" checked={reply} onChange={e => setReply(e.target.checked)} /><span>Draft {p.followUp.channel === 'text' ? 'a text' : 'an email'}: {p.followUp.goal}</span></label>
          </div>
        )}
      </div>
      <footer>
        <Button look="main" busy={busy === 'save'} disabled={!who || (who === 'new' && !name.trim())} onClick={save}>Save these</Button>
        <Button look="quiet" onClick={() => set({ tasks: [...p.tasks, { title: '', due: null, duePhrase: null, kind: 'todo' }] })}>Add a task</Button>
        <span className="spacer" />
        <Button look="quiet" onClick={() => run('drop', async () => { if (p.id) await call('dismissProposal', { id: p.id }); onDone(); })}>Discard</Button>
      </footer>
    </section>
  );
}
