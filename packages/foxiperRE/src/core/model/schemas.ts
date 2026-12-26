import { z } from 'zod';

export const NoteSchema = z.object({
  person_name: z.string().nullable(),
  side: z.enum(['buyer', 'seller']).nullable(),
  kind: z.enum(['call', 'showing', 'meeting', 'text', 'email', 'letter', 'visit', 'note']),
  summary: z.string().max(600),
  stated: z.array(z.string().max(200)).max(6),
  tasks: z.array(z.object({ title: z.string().min(2).max(140), when: z.string().max(80).nullable(), kind: z.enum(['promise', 'deadline', 'follow_up', 'todo']) })).max(8),
  follow_up: z.object({ channel: z.enum(['text', 'email']), goal: z.string().max(200) }).nullable(),
});
export const FollowUpSchema = z.object({ subject: z.string().max(120), body: z.string().min(10).max(2400) });
export const CopySchema = z.object({
  subject: z.string().max(120),
  sentences: z.array(z.object({ text: z.string().min(2).max(400), fact_ids: z.array(z.number().int()) })).min(2).max(20),
});
export const ReviewSchema = z.object({ concerns: z.array(z.object({ quote: z.string().max(300), reason: z.string().max(300), suggestion: z.string().max(300) })).max(8) });
/** No field for a date, a number, a page or a clause: the model has no way to supply one. */
export const PassageSchema = z.object({ items: z.array(z.object({ id: z.number().int(), type: z.enum(['deadline', 'event', 'neither']), label: z.string().max(90) })).max(12) });
export const PartiesSchema = z.object({ seller: z.string().max(160), buyer: z.string().max(160), address: z.string().max(160) });
export const PointsSchema = z.object({ points: z.array(z.string().min(5).max(320)).min(1).max(6) });
