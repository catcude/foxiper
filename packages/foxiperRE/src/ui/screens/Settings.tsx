import { useState } from 'react';
import type { Answer, Settings as S } from '../../core/types.ts';
import { Button, Check, Field } from '../components/bits.tsx';
import { call, showDay, today, useAction, useApp, useCall } from '../lib.tsx';
import { Inline } from './People.tsx';

export function Settings() {
  const { data: s } = useCall('settings'), { data: model, reload } = useCall('modelStatus'), { data: backups } = useCall('backups'), { data: vault } = useCall('protection');
  const { tour } = useApp(), { busy, run } = useAction(), [asking, setAsking] = useState<string | null>(null);
  if (!s) return <div className="page" aria-busy="true" />;
  const save = (p: Partial<S>) => run('save', () => call('saveSettings', p), 'Saved.');
  const text = (k: 'agentName' | 'licensedName' | 'teamName' | 'phone' | 'email' | 'website' | 'mailAddress' | 'mlsName' | 'modelName' | 'modelUrl', label: string, hint?: string, placeholder?: string) => <Inline label={label} value={s[k]} hint={hint} placeholder={placeholder} save={v => save({ [k]: v })} />;
  return (
    <div className="page">
      <h1 tabIndex={-1}>Settings</h1>
      <div className="row wrap tour-door"><Button onClick={tour}>Show me around</Button><span className="hint">A one-minute tour of the house. It uses made-up people and leaves your records alone.</span></div>
      <section>
        <h2>Your license</h2>
        <Inline label="Broker’s name" value={s.brokerName} hint="Exactly as registered with TREC. Copy it from your license record, including LLC or Limited." save={v => save({ brokerName: v })} />
        {s.brokerName && (s.brokerConfirmedAt ? <p className="confirmed"><Check />You confirmed "{s.brokerName}", {showDay(s.brokerConfirmedAt.slice(0, 10)).toLowerCase() === 'today' ? 'today' : showDay(s.brokerConfirmedAt.slice(0, 10))}.</p>
          : <div className="notice row wrap"><span>Does "{s.brokerName}" match your license record, letter for letter?</span><Button look="main" onClick={() => run('confirm', () => call('confirmBroker', { name: s.brokerName }), 'Confirmed.')}>Yes, it matches</Button></div>)}
        <div className="two">{text('licensedName', 'Your name as licensed')}{text('teamName', 'Registered team name', 'Leave blank if you don’t use one.')}</div>
        <div className="two">{text('agentName', 'What to call you')}{text('phone', 'Phone on ads')}</div>
        <div className="two">{text('email', 'Email on ads')}{text('website', 'Website')}</div>
        {text('mailAddress', 'Mailing address on group emails', 'An office address or PO box is fine. People you email will see it.')}
      </section>
      <section>
        <h2>Staying in touch</h2>
        <Inline label="People to reach each week" type="number" value={String(s.weeklyReach)} hint="Today shows this many and no more. Busy season at school? Make it two. Zero hides the list." save={v => save({ weeklyReach: Math.min(50, Math.max(0, Math.round(+v || 0))) })} />
      </section>
      <section>
        <h2>Your MLS</h2>
        <div className="two">{text('mlsName', 'MLS')}<Inline label="Description limit, in characters" type="number" value={s.mlsLimit ? String(s.mlsLimit) : ''} save={v => save({ mlsLimit: +v > 0 ? Math.round(+v) : null })} /></div>
        <Field label="Broker details in public remarks">{id => <select id={id} value={s.mlsBrokerInRemarks} onChange={e => save({ mlsBrokerInRemarks: e.target.value as S['mlsBrokerInRemarks'] })}><option value="unknown">I haven’t checked the rule</option><option value="forbidden">Not allowed</option><option value="required">Required</option></select>}</Field>
      </section>
      <section>
        <h2>Two answers to get in writing</h2>
        <AnswerField label="What does your broker require for AI use, client data and ad review?" a={s.brokerAiAnswer} save={a => save({ brokerAiAnswer: a })} />
        <AnswerField label="What does your MLS say about using its data with AI?" a={s.mlsAiAnswer} save={a => save({ mlsAiAnswer: a })} />
        <p className="hint">Until both say yes, keep MLS records out of this app.</p>
      </section>
      <Samples key={s.writingSamples.join('|')} value={s.writingSamples} save={v => save({ writingSamples: v })} />
      <section>
        <h2>Writing model</h2>
        <p className={model?.ok ? 'confirmed' : ''}>{model?.ok && <Check />}{model ? model.message : 'Looking…'} <button type="button" className="link" onClick={() => void reload()}>Check again</button></p>
        <details><summary>Change the model</summary><div className="two">{text('modelName', 'Model name', 'Blank uses the same Qwen model Foxiper finds.')}{text('modelUrl', 'Address', 'Has to be on this computer, so notes stay here.')}</div></details>
      </section>
      <section>
        <h2>Your data</h2>
        <p>Everything is on this computer. A backup is made each day you open the app, and the last 14 are kept beside your data. They won’t help if the computer is lost, so use Time Machine as well.</p>
        {vault === 'off' && <p className="notice">FileVault is off, so someone with this Mac could read your client records. You can turn it on in System Settings, Privacy &amp; Security.</p>}
        <div className="row wrap"><Button busy={busy === 'backup'} onClick={() => run('backup', () => call('backupNow'), 'Backed up.')}>Back up now</Button><Button onClick={() => run('export', async () => { await call('exportCsv'); })}>Export to spreadsheets</Button><Button look="quiet" onClick={() => call('showDataFolder')}>Show the folder</Button></div>
        {!!backups?.length && <ul className="backups">{backups.map(b => <li key={b.name}><span>{new Date(b.at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}<small>{{ daily: 'Daily', manual: 'You made this', 'before-restore': 'Before a restore' }[b.kind]}</small></span>
          {asking === b.name ? <span className="row"><span className="hint">Replaces what’s here now. Opt-outs are kept.</span><Button look="danger" busy={busy === 'restore'} onClick={async () => { if (await run('restore', () => call('restore', { name: b.name }), 'Restored. A copy of what you had was saved first.')) setAsking(null); }}>Restore</Button><Button look="quiet" onClick={() => setAsking(null)}>Cancel</Button></span> : <Button look="quiet" onClick={() => setAsking(b.name)}>Restore…</Button>}</li>)}</ul>}
      </section>
    </div>
  );
}
function AnswerField({ label, a, save }: { label: string; a: Answer; save(a: Answer): void }) {
  return <div className="answer"><Inline label={label} value={a.text} placeholder="Not answered yet" save={v => save({ text: v, date: v ? a.date ?? today() : null })} />{a.text && <Field label="Date">{id => <input id={id} type="date" value={a.date ?? ''} onChange={e => save({ ...a, date: e.target.value || null })} />}</Field>}</div>;
}
function Samples({ value, save }: { value: string[]; save(v: string[]): void }) {
  const [v, setV] = useState([value[0] ?? '', value[1] ?? '']);
  return <section><h2>How you write</h2><p className="hint">Paste two messages you’ve sent, with names taken out. Follow-ups will sound more like you.</p><div className="two">{v.map((x, i) => <textarea key={i} aria-label={`Writing sample ${i + 1}`} value={x} onChange={e => setV(v.map((o, n) => (n === i ? e.target.value : o)))} onBlur={() => { const next = v.map(t => t.trim()).filter(Boolean); if (next.join('|') !== value.join('|')) save(next); }} />)}</div></section>;
}
