import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { WindowApi } from '../main/ipc.ts';
import type { DraftType, InteractionKind, Role, Screen, TaskKind, Touch } from '../core/types.ts';

declare global {
  interface Window { fre: { call(name: string, arg?: unknown): Promise<{ value?: any; error?: string; code?: string }>; ready(): Promise<Go | null>; on(ch: 'changed' | 'go', fn: (d: any) => void): () => void; mac: boolean } }
}
export interface Go { screen: Screen; record: number | null }
type Out<K extends keyof WindowApi> = Awaited<ReturnType<WindowApi[K]>>;
type Arg<K extends keyof WindowApi> = Parameters<WindowApi[K]> extends [] ? [] : Parameters<WindowApi[K]>;

export async function call<K extends keyof WindowApi>(name: K, ...arg: Arg<K>): Promise<Out<K>> {
  const r = await window.fre.call(name, arg[0]);
  if (r.error !== undefined) throw new Error(r.error);
  return r.value;
}

/** Loads something and keeps it fresh: any change in the app, from this window or from Foxiper, reloads it. */
export function useCall<K extends keyof WindowApi>(name: K, ...arg: Arg<K>) {
  const [data, setData] = useState<Out<K> | null>(null), [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(arg[0] ?? null), latest = useRef(0);
  const load = useCallback(async () => {
    const n = ++latest.current;
    try { const v = await call(name, ...arg); if (n === latest.current) { setData(v); setError(null); } }
    catch (e) { if (n === latest.current) setError((e as Error).message); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, key]);
  useEffect(() => { void load(); return window.fre.on('changed', () => void load()); }, [load]);
  return { data, error, reload: load };
}

export interface App { tour(): void; go(screen: Screen, record?: number | null): void; say(message: string, tone?: 'ok' | 'bad'): void }
export const AppContext = createContext<App>({ tour() {}, go() {}, say() {} });
export const useApp = () => useContext(AppContext);

/** Runs an action from a button: tracks whether it's busy and says what went wrong. */
export function useAction() {
  const { say } = useApp(), [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(async (label: string, fn: () => Promise<unknown>, done?: string): Promise<boolean> => {
    setBusy(label);
    try { await fn(); if (done) say(done); return true; }
    catch (e) { say((e as Error).message, 'bad'); return false; }
    finally { setBusy(null); }
  }, [say]);
  return { busy, run };
}

export const ROLE: Record<Role, string> = { buyer: 'Buyer', seller: 'Seller', both: 'Buyer and seller', other: 'Not set' };
export const KIND: Record<TaskKind, string> = { promise: 'Promise', deadline: 'Their deadline', follow_up: 'Follow up', todo: 'To do' };
export const DRAFT: Record<DraftType, string> = { mls: 'MLS description', caption: 'Social caption', buyer_email: 'Buyer email', flyer: 'Flyer text', follow_up_text: 'Text message', follow_up_email: 'Email', letter: 'Letter', group_email: 'Group email' };
export const TOUCH: Record<Touch, string> = { call: 'Called', text: 'Texted', email: 'Emailed', meeting: 'Saw them', letter: 'Sent a letter', visit: 'Dropped by' };
export const HOW: Record<InteractionKind, string> = { ...TOUCH, showing: 'Showing', note: 'Note' };

const local = (day: string) => new Date(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10));
export function showDay(day: string | null): string {
  if (!day) return 'No date';
  const d = local(day), now = new Date(), n = Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}
export const clock = (t: string) => (t ? new Date(`2000-01-01T${t}`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '');
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
