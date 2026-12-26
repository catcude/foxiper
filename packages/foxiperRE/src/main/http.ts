import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import type { Desk } from '../core/desk.ts';
import { todayView } from '../core/today.ts';
import { SCREENS, UserError, type DraftView } from '../core/types.ts';

export interface ToolHost {
  desk: Desk;
  open(screen: (typeof SCREENS)[number], record: number | null): void;
  changed(): void;
}
const tool = <S extends z.ZodType>(input: S, run: (h: ToolHost, input: z.infer<S>) => unknown) => ({ input, run: run as (h: ToolHost, input: unknown) => unknown });
const id = z.number().int().positive();
const brief = (v: DraftView) => ({ draft_id: v.id, type: v.type, subject: v.subject || undefined, text: v.body, status: 'waiting for her approval', problems: v.check.blocks.map(b => b.message), summary: v.check.summary });

/**
 * Everything Foxiper can do, all of it. There is no tool to approve, send, publish, delete, or change a permission or setting,
 * and there must never be one: those exist only as window actions in ipc.ts.
 */
export const TOOLS = {
  open_app: tool(z.strictObject({ screen: z.enum(SCREENS).default('today'), record: id.optional() }), (h, i) => { h.open(i.screen, i.record ?? null); return { opened: i.screen }; }),
  get_today: tool(z.strictObject({}), h => {
    const t = todayView(h.desk.store), waiting = h.desk.store.drafts().filter(d => d.status === 'draft').length;
    return { date: t.today, contact: t.queue.slice(0, 5).map(q => ({ name: q.name, reason: q.reason })), tasks: t.due.slice(0, 8).map(x => ({ title: x.title, due: x.due, person: x.contactName })), drafts_waiting: waiting,
      // Only dates she confirmed. Names and clauses from a contract stay in the app.
      dates: h.desk.dates(7).slice(0, 8).map(x => ({ what: x.label, date: x.date, about: x.kind === 'deadline' ? x.who : undefined })),
      listings: h.desk.store.properties().slice(0, 12).map(p => ({ property_id: p.id, address: p.address })) };
  }),
  add_note: tool(z.strictObject({ text: z.string().min(1).max(6000), contact_id: id.optional() }), async (h, i) => {
    const p = h.desk.store.addProposal(await h.desk.propose(i.text, i.contact_id ?? null));
    h.changed();
    return { proposal_id: p.id, status: 'waiting for her to confirm in the app', summary: p.summary, tasks: p.tasks.map(t => ({ title: t.title, due: t.due })), which_person: p.contactId ? undefined : p.matches.map(m => ({ name: m.name, hint: m.hint })), left_out: p.removed };
  }),
  find_contact: tool(z.strictObject({ name: z.string().min(2).max(80) }), (h, i) => ({ matches: h.desk.matches(i.name).slice(0, 5).map(m => ({ contact_id: m.id, name: m.name, role: m.role })) })),
  draft_follow_up: tool(z.strictObject({ contact_id: id, goal: z.string().min(3).max(400), channel: z.enum(['text', 'email']).optional() }), async (h, i) => {
    const v = await h.desk.draftFollowUp(i.contact_id, i.goal, { channel: i.channel });
    h.changed();
    return brief(v);
  }),
  draft_listing: tool(z.strictObject({ property_id: id, formats: z.array(z.enum(['mls', 'caption', 'buyer_email', 'flyer'])).min(1).max(4) }), async (h, i) => {
    const v = await h.desk.draftListing(i.property_id, i.formats);
    h.changed();
    return { drafts: v.map(brief) };
  }),
};

const LIMIT = 32 * 1024;
function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = []; let n = 0;
    req.on('data', (d: Buffer) => { n += d.length; if (n > LIMIT) { reject(new UserError('Too long.', 'too_large')); req.pause(); } else parts.push(d); });
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    req.on('error', reject);
  });
}

export async function startHttp(host: ToolHost, token: string, onUse: () => void = () => {}): Promise<{ server: Server; port: number }> {
  const want = Buffer.from(`Bearer ${token}`);
  const server = createServer(async (req, res) => {
    const reply = (code: number, body: unknown) => send(res, code, body);
    try {
      const { port } = server.address() as AddressInfo;
      // A web page in her browser can reach 127.0.0.1. It always sends an Origin on a POST, and after DNS rebinding it sends its own Host.
      if (req.headers.host !== `127.0.0.1:${port}`) return reply(403, { error: 'Unexpected host.' });
      if (req.headers.origin !== undefined || req.headers['sec-fetch-site'] !== undefined) return reply(403, { error: 'Browsers can’t use this.' });
      const got = Buffer.from(req.headers.authorization ?? '');
      if (got.length !== want.length || !timingSafeEqual(got, want)) return reply(401, { error: 'Missing or wrong token.' });
      const name = /^\/tools\/([a-z_]+)$/.exec(req.url ?? '')?.[1];
      if (!name || !Object.hasOwn(TOOLS, name)) return reply(404, { error: 'No such tool.' });
      if (req.method !== 'POST') return reply(405, { error: 'Use POST.' });
      if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) return reply(415, { error: 'Send JSON.' });
      onUse();
      const t = TOOLS[name as keyof typeof TOOLS];
      let json: unknown;
      try { json = JSON.parse((await readBody(req)) || '{}'); } catch (e) { if (e instanceof UserError) throw e; return reply(400, { error: 'That isn’t JSON.' }); }
      const input = t.input.safeParse(json);
      if (!input.success) return reply(400, { error: input.error.issues.map(i => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ') });
      reply(200, await t.run(host, input.data));
    } catch (e) {
      if (e instanceof UserError) return reply(e.code === 'too_large' ? 413 : e.code === 'model_offline' ? 503 : 422, { error: e.message, code: e.code });
      console.error('Tool failed:', (e as Error).name);          // the message could contain client details, so only the kind is logged
      reply(500, { error: 'Something went wrong in Foxiper Real Estate.' });
    }
  });
  server.requestTimeout = 30_000;
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return { server, port: (server.address() as AddressInfo).port };
}
function send(res: ServerResponse, code: number, body: unknown) {
  if (res.headersSent) return;
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(code === 413 ? { Connection: 'close' } : {}) });
  res.end(JSON.stringify(body));
}
