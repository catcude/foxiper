import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Button, Check, Key, Lock } from '../components/bits.tsx';
import { Fox } from '../house/Fox.tsx';
import { HouseArt } from '../house/House.tsx';

/** Every name and number below is made up. This page makes no calls, so it can't read or change her records. */
const DWELL = 7500;
const At = ({ s, className = '', children }: { s: number; className?: string; children: ReactNode }) => <div className={`beat ${className}`} style={{ '--s': `${s}s` } as CSSProperties}>{children}</div>;
const Press = ({ s, children }: { s: number; children: ReactNode }) => <span className="fake-btn pressed" style={{ '--s': `${s}s` } as CSSProperties}>{children}</span>;
const LIT = { today: 1, people: 1, listings: 1, deals: 1, sides: 1, settings: 0 };

const STEPS: { title: string; text: string; scene: ReactNode }[] = [
  { title: 'Your house', text: 'Each room is one part of your work. A yellow room has something waiting for you. No yellow, nothing waiting.',
    scene: <div className="tour-house"><HouseArt waiting={LIT} /></div> },
  { title: 'Today', text: 'Something happened? Type it in, however messy. You get cards to check and fix. Nothing is saved until you press Save these.',
    scene: <div className="stack"><At s={0.2} className="fake-note"><span className="typed">Showed Maple St to Elena. Send roof info Friday.</span></At>
      <div className="pair"><At s={2.6} className="fake-slip"><b>What happened</b>Elena saw Maple St.</At><At s={3.1} className="fake-slip"><b>Task</b>Send roof info, Friday</At></div><At s={3.8}><Press s={5}>Save these</Press></At></div> },
  { title: 'People', text: 'Were you in touch? One press logs it. Put people in groups, such as renters or homeowners, to write to them together.',
    scene: <div className="stack"><At s={0.2} className="fake-card"><b>Ben Whitlock</b><span className="small">Last contact 120 days ago</span><div className="fake-row"><span className="fake-btn">Called</span><span className="fake-btn">Texted</span><Press s={1.6}>Dropped by</Press></div></At>
      <At s={2.4} className="fake-ok"><Check />Logged: dropped by, Ben Whitlock.</At><At s={3.6} className="fake-row"><span className="fake-chip">Renters</span><span className="fake-chip">Homeowners</span></At></div> },
  { title: 'Drafts', text: 'Read every draft before it goes out. Press Approve, then Copy, and send it from your own email. Nothing sends itself.',
    scene: <div className="stack"><At s={0.2} className="fake-card letter"><span className="small">Email for Elena Garcia</span>Hi Elena, you asked about the roof. I’m checking its age with the seller and will let you know.</At>
      <div className="fake-row"><At s={1.6}><Press s={2.6}><Key turned />Approve</Press></At><At s={3.4}><Press s={4.4}><Lock open />Copy</Press></At></div><At s={5.2} className="fake-ok">Now you send it.</At></div> },
  { title: 'Listings', text: 'Tick Checked only for facts you’ve confirmed. The description and captions are written from those.',
    scene: <div className="stack"><At s={0.2} className="fake-card facts-card">{[['Bedrooms', '3', 1], ['Kitchen', 'Updated in 2022', 1.7], ['Roof', 'Not sure yet', 0]].map(([k, v, s]) => <div key={k}><b>{k}</b><span>{v}</span><i className={s ? 'box on' : 'box'} style={{ '--s': `${s}s` } as CSSProperties}>{s ? <Check /> : null}</i></div>)}</At>
      <At s={3} className="fake-card letter">Three bedrooms, and a kitchen updated in 2022.</At></div> },
  { title: 'Deals', text: 'Add a signed contract and check each date against it. A date reaches Today only after you confirm it. I can miss one, so keep your own list for now.',
    scene: <div className="stack"><At s={0.2} className="fake-page"><i /><i /><p>Buyer may end this contract <b className="found late-found">within 7 days</b> after the effective date.</p><i /></At>
      <At s={2.2} className="fake-card"><span className="small">Page 2</span><b>Option period ends Monday, January 12</b><Press s={4.2}>Yes, that’s right</Press></At><At s={5} className="fake-ok"><Check />It’s on Today.</At></div> },
  { title: 'Buyers & Sellers', text: 'Keep showings, what people said, and offers side by side. A cost you haven’t entered shows as unknown. Checklists help you launch and close.',
    scene: <div className="stack"><At s={0.2} className="fake-card offers-card"><div><span /><b>Offer A</b><b>Offer B</b></div><div><span>Price</span><span>$415,000</span><span>$408,000</span></div><div><span>Repairs</span><span className="small">Unknown</span><span>$2,000</span></div></At>
      <At s={2.2} className="fake-card ticks">{['Photos taken', 'Lockbox and sign up', 'Description approved'].map((t, n) => <div key={t}><i className="box on" style={{ '--s': `${3 + n * 0.8}s` } as CSSProperties}><Check /></i>{t}</div>)}</At></div> },
  { title: 'Once a week', text: 'Open Settings and press Back up now. The copy stays on this Mac, so use Time Machine too. That’s the whole house.',
    scene: <div className="stack"><At s={0.4}><Press s={2}>Back up now</Press></At><At s={2.8} className="fake-card fake-backup"><Check /><b>Backed up</b><span className="small">Friday, 4:10 PM</span></At></div> },
];

export function Tutorial({ leave }: { leave(): void }) {
  const [still, setStill] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [{ at, n, whole }, setAt] = useState({ at: 0, n: 0, whole: false }), [playing, setPlaying] = useState(true);
  const step = STEPS[at]!, last = at === STEPS.length - 1, moving = playing && !still;
  const to = (x: number) => { if (x >= 0 && x < STEPS.length) setAt(o => ({ at: x, n: o.n + 1, whole: !playing })); };   // paused: show the finished picture, not a frozen blank one
  const again = () => { setPlaying(true); setAt(o => ({ at: 0, n: o.n + 1, whole: false })); };
  useEffect(() => { const q = matchMedia('(prefers-reduced-motion: reduce)'), f = () => setStill(q.matches); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, []);
  useEffect(() => { if (!moving || last) return; const t = setTimeout(() => to(at + 1), DWELL); return () => clearTimeout(t); }, [at, n, moving, last]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowRight') to(at + 1); else if (e.key === 'ArrowLeft') to(at - 1); else if (e.key === 'Escape') leave(); else return;
      e.preventDefault();
    };
    addEventListener('keydown', key); return () => removeEventListener('keydown', key);
  }, [at, playing, leave]);
  return (
    <div className={`page tour${still || whole ? ' whole' : playing ? '' : ' paused'}`}>
      <div className="row"><h1 tabIndex={-1}>A look around</h1><span className="spacer" /><Button look="quiet" onClick={leave}>Leave the tour</Button></div>
      <div className="tour-stage" key={`${at}-${n}`} aria-hidden="true">{step.scene}<div className={`tour-fox${at % 2 ? ' left' : ''}`}><Fox /></div></div>
      <div className="tour-words" aria-live="polite" aria-atomic="true"><p className="hint">Step {at + 1} of {STEPS.length}</p><h2>{step.title}</h2><p>{step.text}</p></div>
      <div className="row wrap">
        <Button disabled={at === 0} onClick={() => to(at - 1)}>Back</Button>
        {last ? <Button look="main" onClick={leave}>Done</Button> : <Button look="main" onClick={() => to(at + 1)}>Next</Button>}
        {!still && !last && <Button onClick={() => setPlaying(!playing)}>{playing ? 'Pause' : 'Play'}</Button>}
        <Button look="quiet" onClick={again}>Start over</Button>
        <span className="spacer" />
        <ol className="tour-dots">{STEPS.map((s, i) => <li key={s.title}><button type="button" aria-label={`Step ${i + 1}: ${s.title}`} aria-current={i === at ? 'step' : undefined} onClick={() => to(i)} /></li>)}</ol>
      </div>
      <p className="hint after-hint">{still ? 'Reduce Motion is on, so each step waits for you.' : 'The arrow keys move between steps, and Esc leaves.'} The people here are made up.</p>
    </div>
  );
}
