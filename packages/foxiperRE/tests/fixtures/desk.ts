import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Desk } from '../../src/core/desk.ts';
import { Model } from '../../src/core/model/adapter.ts';
import { Store } from '../../src/core/store.ts';
import { fakeOllama, type Reply } from './ollama.ts';

/** Monday 5 January 2026, mid-morning. */
export const NOW = new Date(2026, 0, 5, 10, 0);

export async function makeDesk(replies: Record<string, Reply> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fre-'));
  let now = NOW;
  const ollama = await fakeOllama(replies);
  const state = { store: new Store(join(dir, 'desk.db'), () => now) };
  state.store.saveSettings({ modelUrl: ollama.url });
  const model = new Model(() => { const s = state.store.settings(); return { url: s.modelUrl, model: s.modelName }; });
  const desk = new Desk(() => state.store, model);
  return { dir, ollama, state, desk, model, get store() { return state.store; }, setNow: (d: Date) => { now = d; } };
}
export type Made = Awaited<ReturnType<typeof makeDesk>>;

export function identity(m: Made) {
  m.store.saveSettings({ agentName: 'Rosa Example', licensedName: 'Rosa Example', brokerName: 'Sample Oak Realty LLC', phone: '512-555-0142', email: 'rosa@example.com', mlsLimit: 1000, mlsBrokerInRemarks: 'forbidden' });
  m.store.confirmBroker('Sample Oak Realty LLC');
}
export function mapleStreet(m: Made) {
  const p = m.store.addProperty({ address: '412 Maple St', city: 'Round Rock', zip: '78664' });
  const facts: [string, string, boolean][] = [['Bedrooms', '3', true], ['Bathrooms', '2', true], ['Living area', '1,840 sq ft', true], ['Yard', 'Fenced back yard with two pecan trees', true], ['Entry', 'Step-free entry', true], ['Roof', 'Replaced in 2021', false], ['Pool', 'No', true]];
  for (const [label, value, verified] of facts) m.store.saveFact({ propertyId: p.id, key: '', label, value, verified, source: 'seller' });
  return m.store.getProperty(p.id);
}
