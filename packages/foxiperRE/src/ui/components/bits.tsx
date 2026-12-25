import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';

type Look = 'main' | 'plain' | 'quiet' | 'danger';
export function Button({ look = 'plain', busy, children, className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { look?: Look; busy?: boolean }) {
  return <button type="button" {...p} className={`btn ${look} ${className}`} disabled={p.disabled || busy} aria-busy={busy || undefined}>{children}</button>;
}
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string, hintId: string | undefined) => ReactNode }) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label>{children(id, hint ? `${id}h` : undefined)}{hint && <p className="hint" id={`${id}h`}>{hint}</p>}</div>;
}
export function Dialog({ title, onClose, children, wide }: { title: string; onClose(): void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'wide' : ''} aria-labelledby={id} onCancel={e => { e.preventDefault(); onClose(); }}>
      <header><h2 id={id}>{title}</h2><Button look="quiet" onClick={onClose}>Close</Button></header>
      {children}
    </dialog>
  );
}
export const Check = () => <svg className="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8.5 3.2 3.2L13 5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
export const Lock = ({ open }: { open: boolean }) => <svg className={`ico lock${open ? ' open' : ''}`} viewBox="0 0 16 18" aria-hidden="true"><path className="shackle" d="M4.5 8V5.5a3.5 3.5 0 0 1 7 0V8" fill="none" stroke="currentColor" strokeWidth="2" /><rect x="2" y="8" width="12" height="9" rx="2" fill="currentColor" /></svg>;
export const Key = ({ turned }: { turned: boolean }) => (
  <svg className={`key${turned ? ' turned' : ''}`} viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="21" className="plate-ring" /><g className="turn"><circle cx="22" cy="13" r="6.5" fill="none" stroke="currentColor" strokeWidth="3.6" /><path d="M22 19.5V35m0-3h6m-6-5.5h4.5" fill="none" stroke="currentColor" strokeWidth="3.6" strokeLinecap="round" /></g></svg>
);
/** A checkbox that flips at once and flips back if the save fails. */
export function Tick({ checked, save, ...p }: { checked: boolean; save(v: boolean): Promise<boolean>; 'aria-label'?: string }) {
  const [on, setOn] = useState(checked);
  useEffect(() => setOn(checked), [checked]);
  return <input type="checkbox" {...p} checked={on} onChange={async e => { const v = e.target.checked; setOn(v); if (!(await save(v))) setOn(!v); }} />;
}
