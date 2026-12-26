import { getDocumentProxy } from 'unpdf';
import { UserError } from './types.ts';

/** Runs in the window, which is sandboxed, so a hostile PDF never meets the part of the app that can touch files. */
interface Bit { x: number; end: number; y: number; text: string; field: boolean }
const MAX_PAGES = 150;

export async function readPdf(bytes: Uint8Array): Promise<string[]> {
  let pdf;
  try { pdf = await getDocumentProxy(bytes, { isEvalSupported: false, disableFontFace: true, stopAtErrors: false } as object); }
  catch (e) {
    throw new UserError((e as Error).name === 'PasswordException' ? 'That PDF has a password. Save a copy without one, then try again.' : 'I couldn’t open that file as a PDF. Nothing was saved.', 'pdf');
  }
  if (pdf.numPages > MAX_PAGES) throw new UserError(`That file has ${pdf.numPages} pages. I stop at ${MAX_PAGES}.`, 'pdf');
  const out: string[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    try {
      const page = await pdf.getPage(n), bits: Bit[] = [];
      for (const i of (await page.getTextContent()).items as any[]) {
        if (typeof i.str === 'string' && i.str.trim()) bits.push({ x: i.transform[4], end: i.transform[4] + i.width, y: i.transform[5], text: i.str, field: false });
      }
      // On a fillable form, what was typed isn't part of the page's text.
      for (const a of (await page.getAnnotations()) as any[]) {
        const box = a.checkBox || a.radioButton, on = box && a.fieldValue && a.fieldValue !== 'Off' && (a.fieldValue === a.exportValue || a.fieldValue === a.buttonValue || a.checkBox);
        const value = a.subtype === 'Widget' ? (box ? (on ? '[X]' : '') : [a.fieldValue].flat().filter((v: unknown) => typeof v === 'string').join(' ')) : a.subtype === 'FreeText' ? a.contentsObj?.str ?? '' : '';
        if (value.trim()) bits.push({ x: a.rect[0], end: a.rect[2], y: a.rect[1], text: value.trim(), field: true });
      }
      out.push(layout(bits));
    } catch { out.push(''); }                                     // an empty page is reported as unreadable, never skipped
  }
  return out;
}

/** Puts pieces back into reading order, and drops each typed value into the blank it was typed over. */
export function layout(bits: Bit[]): string {
  const lines: { y: number; bits: Bit[] }[] = [];
  for (const b of bits.filter(x => !x.field).sort((a, z) => z.y - a.y)) {
    const l = lines.find(x => Math.abs(x.y - b.y) <= 3);
    if (l) l.bits.push(b); else lines.push({ y: b.y, bits: [b] });
  }
  for (const b of bits.filter(x => x.field)) {
    const l = lines.filter(x => x.y >= b.y - 3 && x.y <= b.y + 14).sort((a, z) => Math.abs(a.y - b.y) - Math.abs(z.y - b.y))[0];
    if (l) l.bits.push(b); else lines.push({ y: b.y, bits: [b] });
  }
  return lines.sort((a, z) => z.y - a.y).map(l => {
    let text = '', end = -Infinity, base: Bit | null = null, start = 0, added: { at: number; from: number; to: number; text: string }[] = [];
    const flush = () => {
      if (!base) return;
      let t = base.text;
      for (const a of added.sort((p, q) => q.at - p.at)) t = `${t.slice(0, a.from)} ${a.text} ${t.slice(a.to)}`;
      text += t; added = [];
    };
    for (const b of l.bits.sort((a, z) => a.x - z.x || +a.field - +z.field)) {
      if (base && b.x < end - 1.5) {
        // Written over the previous piece: find the blank nearest to where it sits.
        const chars = base.text.length, at = Math.round(((b.x - base.x) / Math.max(1, base.end - base.x)) * chars);
        const gaps = [...base.text.matchAll(/_[_ ]*_|_| {2,}/g)].map(m => ({ from: m.index, to: m.index + m[0].length })).filter(g => !added.some(a => a.from === g.from));
        const g = gaps.sort((p, q) => dist(p, at) - dist(q, at))[0];
        const spot = base.text.lastIndexOf(' ', at);
        added.push({ at: g?.from ?? Math.max(0, spot), from: g?.from ?? Math.max(0, spot), to: g?.to ?? Math.max(0, spot), text: b.text });
        continue;
      }
      flush();
      if (base) text += b.x - end > 0.8 ? ' ' : '';
      base = b; start = b.x; end = Math.max(b.end, start);
    }
    flush();
    return text.replace(/[ \t]+/g, ' ').trim();
  }).filter(Boolean).join('\n');
}
const dist = (g: { from: number; to: number }, at: number) => (at >= g.from && at <= g.to ? 0 : Math.min(Math.abs(g.from - at), Math.abs(g.to - at)));
