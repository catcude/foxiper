// Foxiper's hands for drafting: write a .docx (from light Markdown) or .csv, then open it in the Mac's own apps
// (Pages for Word files, Numbers for csv). Falls back to whatever the Mac opens that file with.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { Document, Packer, Paragraph, HeadingLevel, TextRun } = require('docx');

const OPENABLE = /\.(docx?|xlsx?|pptx?|pdf|csv|tsv|md|txt|pages|numbers|key)$/i;
const APP = { docx: 'Pages', doc: 'Pages', csv: 'Numbers', tsv: 'Numbers', xlsx: 'Numbers', xls: 'Numbers', pptx: 'Keynote', ppt: 'Keynote' };
const draftsDir = home => path.join(home, 'drafts');
const safeName = s => String(s || 'Untitled').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled';

// A free name: "Report.docx", then "Report 2.docx", ... Never overwrites.
function freePath(dir, base, ext) {
  fs.mkdirSync(dir, { recursive: true });
  let p = path.join(dir, base + ext);
  for (let i = 2; fs.existsSync(p); i++) p = path.join(dir, `${base} ${i}${ext}`);
  return p;
}

// ponytail: headings (#), bullets (-, *), numbered lines and **bold** only; tables/images need a real converter.
function runs(text) {
  return text.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map(t => /^\*\*.+\*\*$/.test(t) ? new TextRun({ text: t.slice(2, -2), bold: true }) : new TextRun(t));
}
function paragraphs(md) {
  return String(md).split(/\r?\n/).map(line => {
    let m;
    if ((m = line.match(/^(#{1,3})\s+(.*)$/))) return new Paragraph({ heading: [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3][m[1].length - 1], children: runs(m[2]) });
    if ((m = line.match(/^\s*[-*]\s+(.*)$/))) return new Paragraph({ bullet: { level: 0 }, children: runs(m[1]) });
    return new Paragraph({ children: runs(line) });          // numbered lines stay as typed ("1. ...")
  });
}

async function createDocument(home, { title, content }) {
  const result = await createDocumentAt(home, draftsDir(home), { title, content });
  if (result.error) return result.error;
  return `Saved and opened ${result.file}${result.opened.startsWith('Error:') ? ` (could not open: ${result.opened.slice(7)})` : ''}`;
}

async function createDocumentAt(home, directory, { title, content }, open = openDocument) {
  if (!String(content || '').trim()) return { error: 'Error: no content to write.' };
  const body = /^\s*#\s/.test(content) || !title ? content : `# ${title}\n\n${content}`;
  const file = freePath(directory, safeName(title), '.docx');
  fs.writeFileSync(file, await Packer.toBuffer(new Document({ sections: [{ children: paragraphs(body) }] })));
  const opened = open({ path: file });
  return { file, opened };
}

const csvCell = v => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function createSpreadsheet(home, { title, rows }) {
  if (!Array.isArray(rows) || !rows.length || !rows.every(Array.isArray)) return 'Error: rows must be a list of rows, each a list of cells (first row = headings).';
  const file = freePath(draftsDir(home), safeName(title), '.csv');           // ponytail: CSV, not .xlsx; add exceljs if formulas/formatting are needed
  fs.writeFileSync(file, '\ufeff' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n');
  const opened = openDocument({ path: file });
  return `Saved and opened ${file}${opened.startsWith('Error:') ? ` (could not open: ${opened.slice(7)})` : ''}`;
}

// Opens a document with `open`. Only document types, so a model can't launch programs through this.
function openDocument({ path: p }) {
  const file = path.resolve(String(p || ''));
  if (!OPENABLE.test(file)) return 'Error: that is not a document type I open.';
  if (!fs.existsSync(file)) return 'Error: no such file.';
  if (process.platform !== 'darwin') return 'Error: opening documents only works on a Mac.';
  const app = APP[path.extname(file).slice(1).toLowerCase()];
  const installed = app && fs.existsSync(`/Applications/${app}.app`);
  spawn('open', installed ? ['-a', app, file] : [file], { detached: true, stdio: 'ignore' }).unref();
  return `Opened ${file}${installed ? ' in ' + app : ''}.`;
}

module.exports = { createDocument, createDocumentAt, createSpreadsheet, openDocument, draftsDir, paragraphs };
