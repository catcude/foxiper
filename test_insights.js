// Run: node test_insights.js
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { parseInsight, insightStory, stale } = require('./insights');
const { readProject } = require('./files');
const { Assistant } = require('./assistant');

const summary = '# Film\n## Status\n- Scene one is animated\n- Audio is not mixed yet\n';
const reply = `VERDICT: Great start, it's coming together!
WORKING: Scene one is animated
GAP: Sound is missing | QUOTE: "Audio is not mixed yet" | FIX: Mix the audio.
GAP: Invented problem | QUOTE: "The render farm crashed nightly" | FIX: Fix the farm.
DIRECTION: Add a trailer`;
const ins = parseInsight(reply, summary);
assert.equal(ins.gaps.length, 1); assert.equal(ins.dropped, 1);            // the made-up quote is refused
assert.equal(ins.gaps[0].fix, 'Mix the audio.');

(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'foxiper-ins-')), a = new Assistant(home);
  const f = path.join(a.projects, 'film', 'SUMMARY.md'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, summary);
  a.backend = { provider: 'ollama', model: 'x', baseUrl: '' }; a.callOllama = async () => ({ content: reply, calls: [] });
  let todo = await a.staleInsights(); assert.equal(todo.length, 1);
  const { file, dropped } = await a.makeInsight(todo[0]);
  const md = fs.readFileSync(file, 'utf8');
  assert.equal(dropped, 1); assert.ok(md.includes(`source: ${f}`) && md.includes('## For Codex') && md.includes('"Audio is not mixed yet"'));
  assert.equal((await a.staleInsights()).length, 0);                           // fresh until the summary changes
  fs.writeFileSync(f, summary + '- more\n'); todo = await a.staleInsights(); assert.equal(todo.length, 1);
  await a.makeInsight(todo[0]); assert.equal(fs.readdirSync(path.join(a.insightsDir, 'archive')).length, 1);   // the old one is kept
  const story = insightStory(fs.readFileSync(file, 'utf8')); assert.match(story.text, /Sound is missing/); assert.match(story.codex, /Mix the audio/);
  const feed = await a.news(); assert.ok(feed.some(s => s.kind === 'insight' && s.codex) && feed.some(s => s.title === 'Film'));
  // read-only window: stays inside projects, even through a symlink
  assert.match(await readProject(a.projects, 'film/SUMMARY.md'), /Scene one/);
  assert.match(await readProject(a.projects, '../data/config.json'), /outside|no such/i);
  assert.match(await readProject(a.projects, '/etc/passwd'), /outside|no such/i);
  try { fs.symlinkSync(os.tmpdir(), path.join(a.projects, 'out')); assert.match(await readProject(a.projects, 'out'), /outside/); } catch (e) { if (e.code !== 'EPERM') throw e; }
  fs.rmSync(home, { recursive: true, force: true }); console.log('ok insights');
})().catch(e => { console.error(e); process.exit(1); });
