import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { startHttp, TOOLS } from '../../src/main/http.ts';
import { identity, makeDesk, mapleStreet, type Made } from '../fixtures/desk.ts';

const TOKEN = 'a'.repeat(64);
let m: Made, port: number, stop: () => void;
const open = vi.fn();
beforeEach(async () => { m = await makeDesk(); const s = await startHttp({ desk: m.desk, open, changed: () => {} }, TOKEN); port = s.port; stop = () => { s.server.closeAllConnections(); s.server.close(); }; });
afterEach(async () => { stop(); m.store.close(); await m.ollama.close(); });

function call(path: string, body: unknown = {}, headers: Record<string, string> = {}, method = 'POST'): Promise<{ code: number; body: any }> {
  return new Promise((resolve, reject) => {
    const r = request({ host: '127.0.0.1', port, path, method, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', ...headers } }, res => {
      let t = ''; res.on('data', d => { t += d; }); res.on('end', () => resolve({ code: res.statusCode!, body: JSON.parse(t) }));
    });
    r.on('error', reject); r.end(typeof body === 'string' ? body : JSON.stringify(body));
  });
}

test('there are exactly six tools, and none of them can approve, send, delete or change permission', () => {
  expect(Object.keys(TOOLS).sort()).toEqual(['add_note', 'draft_follow_up', 'draft_listing', 'find_contact', 'get_today', 'open_app']);
  const src = readFileSync('src/main/http.ts', 'utf8');
  expect(src).not.toMatch(/\.(approve|release|unapprove|delete\w+|setPermission|setContactLimits|saveSettings|confirmBroker|accept|restore|updateDraft)\(/);
});
test('refusals: no token, wrong token, wrong host, browser origin', async () => {
  expect((await call('/tools/get_today', {}, { Authorization: '' })).code).toBe(401);
  expect((await call('/tools/get_today', {}, { Authorization: `Bearer ${'b'.repeat(64)}` })).code).toBe(401);
  expect((await call('/tools/get_today', {}, { Host: `evil.example:${port}` })).code).toBe(403);
  expect((await call('/tools/get_today', {}, { Host: `localhost:${port}` })).code).toBe(403);
  expect((await call('/tools/get_today', {}, { Origin: 'https://evil.example' })).code).toBe(403);
  expect((await call('/tools/get_today', {}, { Origin: 'null' })).code).toBe(403);
  expect((await call('/tools/get_today')).code).toBe(200);
});
test.each(['/tools/approve_draft', '/tools/send', '/tools/delete_contact', '/tools/set_permission', '/tools/__proto__', '/tools/constructor', '/', '/tools/get_today/x'])('no such thing: %s', async p => expect((await call(p)).code).toBe(404));
test('bad input is refused', async () => {
  expect((await call('/tools/get_today', {}, {}, 'GET')).code).toBe(405);
  expect((await call('/tools/find_contact', 'nope')).code).toBe(400);
  expect((await call('/tools/find_contact', { name: 'Elena', approve: true })).code).toBe(400);
  expect((await call('/tools/draft_follow_up', { contact_id: 1, goal: 'hello', purpose: 'service' })).code).toBe(400);
  expect((await call('/tools/add_note', { text: 'x'.repeat(40_000) })).code).toBe(413);
  expect((await call('/tools/get_today', {}, { 'Content-Type': 'text/plain' })).code).toBe(415);
});
test('a note from Foxiper waits for her and saves nothing else', async () => {
  const c = m.store.addContact({ name: 'Elena Garcia', phone: '512-555-0118', email: 'elena@example.com' });
  const r = await call('/tools/add_note', { text: 'showed Maple St to the Garcias, send roof info by Friday' });
  expect(r.body.status).toMatch(/waiting/); expect(m.store.proposals()).toHaveLength(1);
  expect(m.store.tasks()).toEqual([]); expect(m.store.interactions(c.id)).toEqual([]);
  const f = await call('/tools/find_contact', { name: 'Garcia' });
  expect(f.body).toEqual({ matches: [{ contact_id: c.id, name: 'Elena Garcia', role: 'other' }] });       // no phone, no email
});
test('drafts from Foxiper are never approved', async () => {
  identity(m); const p = mapleStreet(m), c = m.store.addContact({ name: 'Elena Garcia' });
  const d = await call('/tools/draft_follow_up', { contact_id: c.id, goal: 'Answer the roof question' });
  expect(d.body.status).toBe('waiting for her approval'); expect(d.body.problems[0]).toMatch(/permission/);
  const l = await call('/tools/draft_listing', { property_id: p.id, formats: ['mls', 'caption'] });
  expect(l.body.drafts).toHaveLength(2);
  expect(m.store.drafts().map(x => x.status)).toEqual(['draft', 'draft', 'draft']);
});
test('open_app passes the screen on', async () => { await call('/tools/open_app', { screen: 'people', record: 3 }); expect(open).toHaveBeenCalledWith('people', 3); });
test('the model being off is a clear answer, not a crash', async () => {
  m.store.saveSettings({ modelUrl: 'http://127.0.0.1:9' });
  const c = m.store.addContact({ name: 'Elena Garcia' });
  expect(await call('/tools/draft_follow_up', { contact_id: c.id, goal: 'hello there' })).toMatchObject({ code: 503, body: { error: expect.stringContaining('Ollama') } });
});
