import '@fontsource/gabarito/latin-600.css';
import '@fontsource/gabarito/latin-700.css';
import '@fontsource-variable/instrument-sans/wght.css';
import './tokens.css';
import './house/house.css';
import './app.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Screen } from '../core/types.ts';
import { House, ROOMS, type Waiting } from './house/House.tsx';
import { AppContext, call, reduceMotion, useCall, type App as AppApi, type Go } from './lib.tsx';
import { Deals } from './screens/Deals.tsx';
import { Listings } from './screens/Listings.tsx';
import { People } from './screens/People.tsx';
import { Settings } from './screens/Settings.tsx';
import { Sides } from './screens/Sides.tsx';
import { Today } from './screens/Today.tsx';
import { Tutorial } from './screens/Tutorial.tsx';

const NONE: Waiting = { today: 0, people: 0, listings: 0, deals: 0, sides: 0, settings: 0 };

function App() {
  const [at, setAt] = useState<Go & { n: number }>({ screen: 'today', record: null, n: 0 }), [toast, setToast] = useState<{ text: string; bad: boolean; n: number } | null>(null), [waking, setWaking] = useState(false), [touring, setTouring] = useState(false);
  const { data: home, error } = useCall('home'), work = useRef<HTMLElement>(null), moved = useRef(false);
  const go = useCallback((screen: Screen, record: number | null = null) => { moved.current = true; setTouring(false); setAt(a => ({ screen, record, n: a.n + 1 })); setToast(t => (t?.bad ? t : null)); }, []);
  const say = useCallback((text: string, tone: 'ok' | 'bad' = 'ok') => setToast(t => ({ text, bad: tone === 'bad', n: (t?.n ?? 0) + 1 })), []);
  // A page of Settings, not a room of its own, so Foxiper's open_app can't be asked for it.
  const tour = useCallback(() => { go('settings'); setTouring(true); }, [go]);
  const app = useMemo<AppApi>(() => ({ tour, go, say }), [tour, go, say]);

  useEffect(() => {
    const off = window.fre.on('go', (g: Go) => go(g.screen, g.record));
    void window.fre.ready().then(g => { if (g) go(g.screen, g.record); });
    void call('firstOpenToday').then(first => { if (first && !reduceMotion()) setWaking(true); });
    return off;
  }, [go]);
  useEffect(() => {
    if (!waking) return;
    const stop = () => setWaking(false), t = setTimeout(stop, 1450);
    addEventListener('pointerdown', stop); addEventListener('keydown', stop);
    return () => { clearTimeout(t); removeEventListener('pointerdown', stop); removeEventListener('keydown', stop); };
  }, [waking]);
  useEffect(() => { if (!toast || toast.bad) return; const t = setTimeout(() => setToast(null), 3500); return () => clearTimeout(t); }, [toast]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || document.querySelector('dialog[open]')) return;
      const r = ROOMS[+e.key - 1];
      if (r) { e.preventDefault(); go(r.id); } else if (e.key === ',') { e.preventDefault(); go('settings'); }
    };
    addEventListener('keydown', key); return () => removeEventListener('keydown', key);
  }, [go]);
  // Moving to a new room moves the keyboard and screen reader there too.
  useEffect(() => {
    if (!moved.current) return;
    work.current?.scrollTo(0, 0); 
    let frame = 0, tries = 0;                                       // the heading appears once the room's data has loaded
    const seek = () => { const h = work.current?.querySelector<HTMLElement>('h1'); if (h) h.focus({ preventScroll: true }); else if (tries++ < 120) frame = requestAnimationFrame(seek); };
    frame = requestAnimationFrame(seek);
    return () => cancelAnimationFrame(frame);
  }, [at.screen, at.n]);

  const { screen, record } = at;
  return (
    <AppContext.Provider value={app}>
      <div className={`app${window.fre.mac ? ' mac' : ''}`}>
        <House screen={screen} waiting={home?.waiting ?? NONE} waking={waking} go={go} />
        <main ref={work} key={touring ? 'tour' : screen}>
          {error && <p className="notice">{error}</p>}
          {screen === 'today' && <Today />}
          {screen === 'people' && <People record={record} />}
          {screen === 'listings' && <Listings record={record} />}
          {screen === 'deals' && <Deals record={record} />}
          {screen === 'sides' && <Sides record={record} />}
          {screen === 'settings' && (touring ? <Tutorial leave={() => go('settings')} /> : <Settings />)}
        </main>
        <div className="toast-area" role="status" aria-live="polite">{toast && <div key={toast.n} className={`toast${toast.bad ? ' bad' : ''}`}><span>{toast.text}</span>{toast.bad && <button type="button" onClick={() => setToast(null)}>OK</button>}</div>}</div>
      </div>
    </AppContext.Provider>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
