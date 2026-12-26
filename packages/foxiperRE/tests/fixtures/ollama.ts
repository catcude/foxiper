import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/** Stands in for Ollama. Answers by skill, and records what it was asked. Every person here is made up. */
export type Reply = (input: any, call: number) => unknown;
export interface FakeOllama { url: string; asked: { skill: string; input: any; body: any }[]; replies: Record<string, Reply>; close(): Promise<void> }

const SKILL_OF: [RegExp, string][] = [[/rough note into a short record/, 'note'], [/draft one follow-up/, 'follow'], [/property copy/, 'copy'], [/housing ad copy/, 'review'], [/weekly update email from a real estate agent/, 'update'], [/email from a real estate agent/, 'group'], [/sort passages from a signed/, 'dates'], [/copy the names of the buyer/, 'parties'], [/explain a list price/, 'points']];

export async function fakeOllama(replies: Record<string, Reply> = {}, port = 0): Promise<FakeOllama> {
  const f: FakeOllama = {
    url: '', asked: [],
    replies: {
      note: i => ({
        person_name: /Garcias/.test(i.note) ? 'the Garcias' : null, side: 'buyer', kind: 'showing', summary: 'Showed Maple St. They liked the yard and are worried about the roof.',
        stated: ['Liked the yard', 'Worried about the roof'],
        tasks: [{ title: 'Send roof age and repair history', when: /by Friday/.test(i.note) ? 'by Friday' : null, kind: 'promise' }],
        follow_up: { channel: 'email', goal: 'Answer the roof question' },
      }),
      follow: i => ({ subject: 'The roof on Maple St', body: `Hi ${i.client.name.split(' ')[0]},\n\nThanks for walking through Maple St with me. You asked about the roof, so I'm getting its age and repair history from the seller and will send it over.\n\nWas there anything else on your mind after seeing it?` }),
      copy: i => ({ subject: 'New on Maple St', sentences: i.facts.slice(0, 5).map((x: any) => ({ text: `${x.fact}: ${x.value}.`, fact_ids: [x.id] })) }),
      group: i => ({ subject: 'Before the next freeze', body: `Hi there,\n\nA cold night is easier with a little prep.\n\n- Cover outdoor faucets.\n- Bring potted plants inside.\n- Find your water shutoff.\n\nIf something about your home is puzzling you, just reply.` }),
      // Like a real small model: right about the obvious ones, and it skips the walk-through.
      dates: i => ({ items: i.passages.map((x: any) => {
        const hit = ([[/deliver the earnest money/, 'Deliver the earnest money'], [/may terminate/, 'Option period ends'], [/deliver a survey/, 'Seller delivers the survey'], [/object to the title/, 'Object to the title commitment']] as const).find(([re]) => re.test(x.text));
        return { id: x.id, type: hit ? 'deadline' : 'neither', label: hit ? hit[1] : '' };
      }) }),
      parties: () => ({ seller: '', buyer: '', address: '' }),
      update: i => ({ subject: 'This week at your home', body: `Hi ${i.seller.name.split(' ')[0]},\n\nWe had ${i.showings} showings this week. People liked the yard. One worry was the age of the roof.\n\nWould you like to talk it through on the phone?` }),
      points: i => ({ points: ['You just redid the kitchen, and it shows.', 'Similar homes nearby sold for $500,000.'] }),
      review: () => ({ concerns: [] }),
      ...replies,
    },
    close: () => new Promise(r => { server.closeAllConnections(); server.close(() => r()); }),
  };
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', d => { raw += d; });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'nomic-embed-text' }, { name: 'qwen3:8b' }] }));
      const body = JSON.parse(raw), sys = body.messages[0].content as string;
      const skill = SKILL_OF.find(([re]) => re.test(sys))![1], input = JSON.parse(body.messages[1].content);
      f.asked.push({ skill, input, body });
      const out = f.replies[skill]!(input, f.asked.filter(a => a.skill === skill).length);
      res.end(JSON.stringify({ message: { content: typeof out === 'string' ? out : JSON.stringify(out) } }));
    });
  });
  await new Promise<void>(r => server.listen(port, '127.0.0.1', r));
  f.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return f;
}
