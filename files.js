// Turns a file into plain text Foxiper can read.
const fs = require('fs');
const os = require('os');
const path = require('path');

const TEXT_EXT = new Set(['.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.log', '.xml', '.html', '.htm', '.yml', '.yaml',
  '.ini', '.cfg', '.js', '.ts', '.jsx', '.tsx', '.py', '.java', '.c', '.cpp', '.h', '.cs', '.go', '.rs', '.rb', '.php', '.sh',
  '.bat', '.ps1', '.sql', '.css', '.rtf', '.srt', '.vtt']);
const MAX_BYTES = 25 * 1024 * 1024;

async function readFileText(filePath, displayName) {
  const name = displayName || path.basename(filePath);
  const ext = path.extname(name).toLowerCase();
  const size = fs.statSync(filePath).size;
  if (size > MAX_BYTES) throw new Error(`${name} is over 25 MB, which is too big for me to read.`);
  const buf = fs.readFileSync(filePath);

  if (ext === '.pdf') {
    const { PDFParse } = require('pdf-parse');
    const parser = new PDFParse({ data: buf });
    let out;
    try { out = await parser.getText(); } finally { if (parser.destroy) await parser.destroy(); }
    out.text = out.text.replace(/\n*-- \d+ of \d+ --\n*/g, '\n\n');
    if (!out.text.trim()) throw new Error(`${name} looks like a scanned PDF (pictures of text), so I can't read it.`);
    return out.text;
  }
  if (ext === '.docx') {
    const mammoth = require('mammoth');
    const out = await mammoth.extractRawText({ buffer: buf });
    return out.value;
  }
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.heic'].includes(ext)) throw new Error("I can't look at pictures yet, only text, PDF and Word files.");
  if (['.doc', '.xls', '.xlsx', '.ppt', '.pptx', '.pages', '.numbers', '.key'].includes(ext)) throw new Error(`I can't read ${ext} files yet. Export it as PDF, .docx or .csv and drop it again.`);
  if (TEXT_EXT.has(ext) || !buf.subarray(0, 4096).includes(0)) return buf.toString('utf8');
  throw new Error(`I don't know how to read ${name}.`);
}

// A folder becomes a listing, newest first, so she can help sort through it.
function readFolder(dir) {
  const rows = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    try {
      const st = fs.statSync(path.join(dir, e.name));
      rows.push({ t: st.mtimeMs, line: `${st.mtime.toISOString().slice(0, 10)}  ${e.isDirectory() ? 'folder' : Math.ceil(st.size / 1024) + ' KB'}  ${e.name}` });
    } catch {}                                        // locked or vanished: skip it
  }
  rows.sort((a, b) => b.t - a.t);
  return `Folder listing of ${dir} (${rows.length} items, newest first; names only, not contents):\n${rows.map(r => r.line).join('\n')}`;
}

// Finds a file path typed in a message: "/Users/...", "~/...", or C:\\... on Windows. Unquoted paths may contain spaces,
// so it tries the longest text first and drops words until something exists. null = no path in the message.
// Network paths (\\\\server\\...) are ignored on purpose: opening one can send your login to that server.
const START = '(?:[a-z]:[\\\\/]|~/|/(?:Users|Volumes|Applications|private|tmp|var)/)';
const expand = p => p.replace(/^~(?=\/)/, os.homedir());
function findPath(text) {
  const q = text.match(new RegExp('["\'`](' + START + '[^"\'`\\n]*)["\'`]', 'i'));
  if (q) { const p = expand(q[1]); return { path: p, exists: fs.existsSync(p) }; }
  const m = text.match(new RegExp('(?:^|[\\s(])(' + START + '[^\\n"<>|?*]*)', 'i'));
  if (!m) return null;
  const words = m[1].split(' ');
  for (let n = words.length; n > 0; n--) {
    const raw = words.slice(0, n).join(' ').trim();
    for (const p of [raw, raw.replace(/[.,;:!)]+$/, '')].map(expand)) if (p.length > 2 && fs.existsSync(p)) return { path: p, exists: true };
  }
  return { path: expand(words[0]), exists: false };
}

// Read-only window into the projects folder. rel is relative to root; "" lists the root. Returns text.
// Symlinks that lead outside root are refused, so a repo can't point her at the rest of the computer.
async function readProject(root, rel = '') {
  let base; try { base = fs.realpathSync(root); } catch { return 'The projects folder does not exist yet.'; }
  let p; try { p = fs.realpathSync(path.resolve(base, String(rel || '.').replace(/^[/\\]+/, ''))); } catch { return 'Error: no such file or folder in projects.'; }
  if (p !== base && !p.startsWith(base + path.sep)) return 'Error: that is outside the projects folder.';
  if (fs.statSync(p).isDirectory()) return readFolder(p);
  const text = (await readFileText(p)).replace(/\r/g, '');
  return text.length > 6000 ? text.slice(0, 6000) + '\n[... rest of the file left out; ask for a smaller file or part ...]' : text;
}

// For logs: every line with a problem word, similar ones grouped. Small models skim past errors in a long
// log, so code does the finding. null = doesn't look like a log.
// ponytail: matches common English problem words only; a log that words its errors differently needs more added here
const PROBLEM = /\b(fatal|critical|crit|panic|error|err|exception|fail(?:ed|ure|s)?|warn(?:ing)?|denied|timed? ?out)\b/i;
function findLogProblems(text) {
  const lines = String(text).split('\n').filter(l => l.trim());
  if (lines.length < 10 || lines.filter(l => /\d{1,2}:\d{2}:\d{2}/.test(l)).length < lines.length / 2) return null;
  const groups = new Map();
  let total = 0;
  for (const l of lines) {
    if (!PROBLEM.test(l)) continue;
    total++;
    const key = l.replace(/\d+/g, '#');
    const g = groups.get(key);
    if (g) { g.count++; g.last = l.trim(); } else groups.set(key, { count: 1, last: l.trim() });
  }
  const list = [...groups.values()].map(g => `${g.count > 1 ? `(${g.count} times, latest) ` : ''}${g.last.slice(0, 300)}`);
  return { lines: lines.length, total, list };
}

// Every SUMMARY.md under a folder: [{ path, mtime }]. Skips libraries and hidden folders.
async function findSummaries(dir) {
  const found = [];
  let entries = []; try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch {}
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!/^(\.|node_modules$|dist$|build$)/i.test(e.name)) found.push(...await findSummaries(p)); }
    else if (/^summary\.md$/i.test(e.name)) try { const st = await fs.promises.stat(p); if (st.size < 1e6) found.push({ path: p, mtime: st.mtimeMs }); } catch {}
  }
  return found;
}

// Sorts a summary into excerpts: what needs you, then what's next, then what's done. These are the file's own
// words, because the everyday model got facts wrong when it retold them.
// ponytail: goes by words in the headings; a file with other headings shows its first two sections
const TRIAGE = [[/\b(needs?|action|to-?do|decisions?|decide|blocked|blockers?|waiting|urgent|approval|questions?)\b/i, 6],
  [/\b(next|not (?:yet )?(?:done|finished)|remaining|left|improvements?|still|open|issues?|problems?)\b/i, 4], [/\b(did|done|status|results?|changed|built|finished|completed|overview)\b/i, 3]];
function triageSummary(md) {
  const [top, ...rest] = String(md).replace(/\r/g, '').replace(/^```[\s\S]*?^```/gm, '').split(/^## +/m);
  const title = (top.match(/^# +(.+)/m) || [])[1];
  const sections = rest.map(s => {
    const [head, ...lines] = s.split('\n');
    const bullet = /^\s*([-*]|\d+[.)])\s+(\[.\]\s*)?/;
    let items = [], list = false;                          // list: the last item ended with ":", so its sub-items belong to it
    for (const l of lines.filter(l => bullet.test(l))) {
      const t = l.replace(bullet, '').trim();
      if (!/^\s/.test(l)) { items.push(t); list = t.endsWith(':'); }
      else if (list) items[items.length - 1] += (items[items.length - 1].endsWith(':') ? ' ' : '; ') + t;
    }
    if (!items.length) items = lines.filter(l => l.trim() && !/^\s*\|/.test(l));
    return { head: head.trim(), items, rank: TRIAGE.findIndex(([re]) => re.test(head)) };
  }).filter(s => s.items.length);
  let pick = TRIAGE.flatMap(([, max], rank) => sections.filter(s => s.rank === rank).slice(0, rank === 2 ? 1 : 2).map(s => ({ ...s, max })));
  if (!pick.length) pick = sections.slice(0, 2).map(s => ({ ...s, max: 4 }));
  const text = pick.map(s => `**${s.head}**\n${s.items.slice(0, s.max).map(i => '- ' + (i.length > 180 ? i.slice(0, 180) + '…' : i)).join('\n')}${s.items.length > s.max ? `\n- …and ${s.items.length - s.max} more` : ''}`).join('\n\n');
  return { title, text: text || top.replace(/^# .*/m, '').trim().slice(0, 600) };
}

module.exports = { readFileText, readFolder, findPath, readProject, findLogProblems, findSummaries, triageSummary };
