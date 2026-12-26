import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { Screen } from '../../core/types.ts';
import { reduceMotion } from '../lib.tsx';
import { Fox } from './Fox.tsx';

type Room = Exclude<Screen, 'settings'>;
export type Waiting = Record<Screen, number>;
export const ROOMS: { id: Room; label: string }[] = [
  { id: 'today', label: 'Today' }, { id: 'people', label: 'People' }, { id: 'listings', label: 'Listings' },
  { id: 'deals', label: 'Deals' }, { id: 'sides', label: 'Buyers & Sellers' },
];
/** Where each room sits on the 400 by 640 drawing, and where the fox stands in it. */
const PLACE: Record<Screen, { box: [number, number, number, number]; fox: [number, number] }> = {
  today: { box: [92, 112, 216, 122], fox: [236, 232] }, people: { box: [44, 246, 138, 146], fox: [160, 386] }, listings: { box: [218, 246, 138, 146], fox: [244, 386] },
  deals: { box: [44, 402, 138, 150], fox: [160, 546] }, sides: { box: [218, 402, 138, 150], fox: [244, 546] }, settings: { box: [300, 552, 92, 84], fox: [286, 612] },
};
const STAIRS = 200;
const pc = (v: number, of: number) => `${(v / of) * 100}%`;
const at = ([x, y]: [number, number]) => ({ left: pc(x, 400), top: pc(y, 640) });

export function skyNow(d = new Date()): 'dawn' | 'day' | 'dusk' | 'night' {
  const h = d.getHours();
  return h < 5 || h >= 21 ? 'night' : h < 8 ? 'dawn' : h < 18 ? 'day' : 'dusk';
}

export function House({ screen, waiting, waking, go }: { screen: Screen; waiting: Waiting; waking: boolean; go(s: Screen): void }) {
  const [sky, setSky] = useState(skyNow);
  useEffect(() => { const t = setInterval(() => setSky(skyNow()), 60_000); return () => clearInterval(t); }, []);
  return (
    <nav className={`house-panel${waking ? ' waking' : ''}`} data-sky={sky} aria-label="Rooms">
      <div className="orb" /><div className="cloud c1" /><div className="cloud c2" />
      <div className="ground" />
      <div className="house">
        <HouseArt waiting={waiting} />

        <Walker screen={screen} />
        {ROOMS.map(r => <RoomButton key={r.id} id={r.id} label={r.label} here={screen === r.id} n={waiting[r.id]} go={go} />)}
        <RoomButton id="settings" label="Settings" here={screen === 'settings'} n={waiting.settings} go={go} />
      </div>
    </nav>
  );
}

/** The drawing alone, with no buttons. The tutorial uses it too. */
export function HouseArt({ waiting }: { waiting: Waiting }) {
  const lit = (r: Screen) => (waiting[r] ? 'room lit' : 'room');
  return (
        <svg viewBox="0 0 400 640" aria-hidden="true" focusable="false">
          {/* Trees and chimney */}
          <g className="tree"><path d="M18 560v-52" /><circle cx="18" cy="492" r="26" /><circle cx="2" cy="508" r="18" /></g>
          <path className="brick" d="M290 86h30v74l-30-28z" /><path className="trim" d="M285 80h40v10h-40z" />
          {/* Shell */}
          <path className="siding" d="M36 238h328v322H36z" />
          <path className="boards" d="M36 262h328M36 286h328M36 310h328M36 334h328M36 358h328M36 382h328M36 406h328M36 430h328M36 454h328M36 478h328M36 502h328M36 526h328M36 550h328" />
          <path className="roof" d="M200 52 392 240H8z" />
          <path className="shingles" d="M178 74h44M154 98h92M130 122h140M106 146h188M82 170h236M58 194h284M34 218h332" />

          {/* Today: attic study */}
          <g className={lit('today')} style={{ '--i': 0, '--wall': 'var(--wall-a)' } as CSSProperties}>
            <path className="wall" d="M200 84 322 206v26H78v-26z" />
            <circle className="pane" cx="200" cy="138" r="20" /><path className="frame" d="M200 118v40M180 138h40" /><circle className="frame" cx="200" cy="138" r="20" />
            <path className="wood" d="M104 200h84v6h-84zM110 206h5v26h-5zM177 206h5v26h-5z" />
            <path className="paper" d="M122 192h24v8h-24zM126 187h24v5h-24z" />
            <path className="metal" d="M164 200v-16l12-8" /><path className="shade" d="m170 172 16-3-2 14z" />
            <path className="cabinet" d="M276 196h34v36h-34z" /><path className="lines" d="M276 214h34M290 205h6M290 223h6" />
            <path className="glow" d="M200 84 322 206v26H78v-26z" />
          </g>
          {/* People: living room */}
          <g className={lit('people')} style={{ '--i': 1, '--wall': 'var(--wall-b)' } as CSSProperties}>
            <path className="wall" d="M44 246h138v140H44z" />
            <path className="metal" d="M113 246v14" /><path className="shade" d="M101 260h24l6 12H95z" />
            <path className="paper" d="M60 282h20v26H60zM86 276h16v20H86zM86 301h16v12H86z" /><circle className="person" cx="70" cy="292" r="4" /><path className="person" d="M62 306c1-8 15-8 16 0z" /><circle className="person" cx="94" cy="284" r="3" /><path className="person" d="M88 294c1-6 11-6 12 0z" />
            <path className="sofa" d="M54 344c0-9 5-13 13-13h52c8 0 13 4 13 13v8h5c5 0 8 3 8 8v18H46v-18c0-5 3-8 8-8z" /><path className="sofa-line" d="M58 352h70v14H58zM93 352v14" />
            <path className="rug" d="M48 382h128v4H48z" /><path className="wood" d="M50 378h5v6h-5zM137 378h5v6h-5z" />
            <path className="glow" d="M44 246h138v140H44z" />
          </g>
          {/* Listings: studio */}
          <g className={lit('listings')} style={{ '--i': 2, '--wall': 'var(--wall-c)' } as CSSProperties}>
            <path className="wall" d="M218 246h138v140H218z" />
            <path className="metal" d="M287 246v14" /><path className="shade" d="M275 260h24l6 12h-36z" />
            <path className="wood" d="m300 386 14-96h4l14 96h-4l-12-84-12 84zM298 344h36v5h-36z" />
            <path className="paper" d="M292 292h48v52h-48z" /><path className="mini-roof" d="m298 320 18-16 18 16z" /><path className="mini-house" d="M302 320h28v18h-28z" /><path className="mini-door" d="M313 327h6v11h-6z" />
            <path className="metal" d="m274 350-10 36M274 350l10 36M274 350v36" /><path className="camera" d="M260 330h27v20h-27zM266 325h9v5h-9z" /><circle className="lens" cx="274" cy="340" r="6" />
            <path className="glow" d="M218 246h138v140H218z" />
          </g>
          {/* Deals: office with the contract on the desk and the dates on the wall */}
          <g className={lit('deals')} style={{ '--i': 3, '--wall': 'var(--wall-d)' } as CSSProperties}>
            <path className="wall" d="M44 402h138v144H44z" />
            <path className="metal" d="M113 402v12" /><path className="shade" d="M101 414h24l6 12H95z" />
            <path className="paper" d="M56 434h46v42H56z" /><path className="cal-top" d="M56 434h46v10H56z" /><path className="lines" d="M56 455h46M56 465.5h46M67.5 444v32M79 444v32M90.5 444v32" /><path className="cal-day" d="M79.7 456h10.2v9H79.7z" />
            <path className="wood" d="M124 456h46v5h-46z" /><path className="binder b1" d="M128 436h8v20h-8z" /><path className="binder b2" d="M137 432h8v24h-8z" /><path className="binder b3" d="M146 438h8v18h-8z" />
            <path className="wood" d="M52 504h92v6H52zM58 510h5v36h-5z" /><path className="cabinet" d="M108 510h32v36h-32z" /><path className="lines" d="M108 528h32M121 519h6M121 537h6" />
            <path className="paper" d="M74 496h30v8H74zM78 491h30v5H78z" /><path className="pen" d="m112 502 12-9 2 2-12 9z" />
            <path className="glow" d="M44 402h138v144H44z" />
          </g>
          {/* Buyers & Sellers: front hall, a door for each side and keys on the hooks */}
          <g className={lit('sides')} style={{ '--i': 4, '--wall': 'var(--wall-e)' } as CSSProperties}>
            <path className="wall" d="M218 402h138v144H218z" />
            <path className="metal" d="M287 402v12" /><path className="shade" d="M275 414h24l6 12h-36z" />
            <path className="door" d="M304 444h42v102h-42z" /><path className="door-line" d="M311 452h28v26h-28zM311 486h28v44h-28z" /><circle className="knob" cx="340" cy="498" r="2.6" />
            <path className="wood" d="M230 444h54v6h-54z" /><g className="keys"><circle cx="240" cy="459" r="4" /><path d="M240 463v12h4M240 470h3" /><circle cx="257" cy="459" r="4" /><path d="M257 463v12h4M257 470h3" /><circle cx="274" cy="459" r="4" /><path d="M274 463v12h4M274 470h3" /></g>
            <path className="wood" d="M228 512h62v6h-62zM233 518h5v28h-5zM280 518h5v28h-5z" /><path className="sofa" d="M230 505h58v7h-58z" /><path className="mat" d="M300 542h50v4h-50z" />
            <path className="glow" d="M218 402h138v144H218z" />
          </g>


          {/* Stairs and floors */}
          <path className="shaft" d="M184 238h32v308h-32z" /><path className="rungs" d="M190 238v308M210 238v308M190 256h20M190 274h20M190 292h20M190 310h20M190 328h20M190 346h20M190 364h20M190 382h20M190 400h20M190 418h20M190 436h20M190 454h20M190 472h20M190 490h20M190 508h20M190 526h20" />
          <path className="trim" d="M4 232h392v10H4zM36 386h148v14H36zM216 386h148v14H216zM30 546h340v16H30z" />
          {/* Yard sign and mailbox */}
          <path className="post" d="M40 580h5v52h-5zM40 580h66v5H40z" /><path className="sign" d="M50 590h54v30H50z" /><path className="metal thin" d="M58 585v5M96 585v5" />
          <text className="sign-text" x="77" y="602" textAnchor="middle">Foxiper</text><text className="sign-text" x="77" y="613" textAnchor="middle">Real Estate</text>
          <g className={waiting.settings ? 'mailbox up' : 'mailbox'}><path className="post" d="M343 594h7v40h-7z" /><path className="box-body" d="M322 596v-16c0-8 5-12 12-12h28c7 0 12 4 12 12v16z" /><path className="box-line" d="M346 596v-16c0-8-5-12-12-12" /><path className="flag" d="M364 584v-24h12v8h-9v16z" /></g>
        </svg>
  );
}

function RoomButton({ id, label, here, n, go }: { id: Screen; label: string; here: boolean; n: number; go(s: Screen): void }) {
  const [x, y, w, h] = PLACE[id].box;
  const rest = !n ? '' : id === 'settings' ? ` ${n === 1 ? 'thing' : 'things'} to fill in` : ' waiting for you';
  return (
    <button type="button" className={`room-button r-${id}`} aria-current={here ? 'page' : undefined} onClick={() => go(id)}
      style={{ left: pc(x, 400), top: pc(y, 640), width: pc(w, 400), height: pc(h, 640) }}>
      <span className="plate">{label}{n > 0 && <>{' '}<b className="n">{n}</b></>}{rest && <span className="sr">{rest}</span>}</span>
    </button>
  );
}

/** Walks to the stairs, along the shaft, then into the room. */
function Walker({ screen }: { screen: Screen }) {
  const ref = useRef<HTMLDivElement>(null), from = useRef<Screen>(screen), [left, setLeft] = useState(false);
  useLayoutEffect(() => {
    const a = PLACE[from.current].fox, b = PLACE[screen].fox, el = ref.current;
    if (!el || from.current === screen) return;
    from.current = screen;
    if (reduceMotion()) return;
    const path: [number, number][] = a[1] === b[1] ? [a, b] : [a, [STAIRS, a[1]], [STAIRS, b[1]], b];
    const legs = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i]![0], p[1] - path[i]![1]));
    const total = legs.reduce((x, y) => x + y, 0) || 1;
    let gone = 0;
    const frames = path.map((p, i) => { gone += i ? legs[i - 1]! : 0; return { ...at(p), offset: gone / total }; });
    setLeft(b[0] < a[0]);
    el.classList.add('walking');
    const run = el.animate(frames, { duration: Math.min(1100, 380 + total * 2), easing: 'ease-in-out' });
    const stop = () => el.classList.remove('walking');
    run.onfinish = stop;
    return () => { run.cancel(); stop(); };
  }, [screen]);
  return <div ref={ref} className="walker" style={at(PLACE[screen].fox)}><div className={left ? 'face left' : 'face'}><Fox /></div></div>;
}
