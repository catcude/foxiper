// Run: node test_commands.js
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { Assistant, parseSchedule } = require('./assistant');
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foxiper-cmd-'));
  const a = new Assistant(dir);
  a.pushHistory('user', 'The Acme invoice number is 4471');
  a.pushHistory('assistant', 'Noted, Acme is 4471.');
  await a.handle('/note call Acme about the late invoice');
  await a.handle('/remember Acme pays late');
  const out = await a.handle('/recall acme');
  for (const s of ['Fact: Acme pays late', 'Note:', '4471']) assert.ok(out.includes(s), s);
  assert.ok(a.systemPrompt().includes('4471'));                         // visible to the model next turn
  await a.handle('/recall zebra');
  assert.match(await a.handle('/recall zebra'), /couldn't find/);        // doesn't find its own searches
  assert.match(await a.handle('/recall'), /Type something/);
  assert.match(await a.handle('/schedule tomorrow 9am call the dentist'), /set for .*9:00.*call the dentist/);
  assert.match(await a.handle('/schedule every friday 2pm payroll'), /Fri.*2:00.*every week.*payroll/);
  assert.match(await a.handle('/schedule sometime soon payroll'), /nothing was scheduled/);
  assert.equal(a.reminders.length, 2);
  assert.match(await a.handle('/schedule'), /dentist[\s\S]*payroll/);
  assert.deepEqual(parseSchedule('in 20 minutes stretch'), { text: 'stretch', in_minutes: 20 });
  assert.equal(parseSchedule('3 pm call mom').text, 'call mom');
  fs.rmSync(dir, { recursive: true });
  console.log('ok');
})().catch(e => { console.error(e); process.exit(1); });

// Newsfeed: one story per file, from her first answer about it.
(async () => {
  const dir = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'foxiper-f-')), a = new Assistant(dir);
  a.backend = { provider: 'ollama', model: 'x', baseUrl: '' }; a.callOllama = async () => ({ content: 'It is a lease.', calls: [] });
  await a.handle('hello'); a.attach('lease.pdf', 'text'); await a.handle('what is this?'); await a.handle('who signed it?');
  assert.deepEqual((await a.news()).map(s => [s.title, s.text]), [['lease.pdf', 'It is a lease.']]);
  // SUMMARY.md files: stay until cleared, come back only when changed.
  const fs = require('fs'), f = a.projects + '/proj/SUMMARY.md'; fs.mkdirSync(a.projects + '/proj/node_modules/x', { recursive: true });
  fs.writeFileSync(f, '# Film\n## What we did\n- Made a scene\n## Tips\n- Hush\n## What I need from you\n1. **Your verdict.** Good?\n   - detail\n2. Send:\n   - a\n   - b\n## Improvements, not yet done\n- Walk cycle\n');
  fs.writeFileSync(a.projects + '/proj/node_modules/x/SUMMARY.md', '# No');
  const mine = async () => (await a.news()).filter(s => s.path);
  let n = await mine(); await a.news();
  assert.equal(n.length, 1); assert.equal(n[0].title, 'Film'); assert.equal(n[0].from, 'proj');
  assert.equal(n[0].text, '**What I need from you**\n- **Your verdict.** Good?\n- Send: a; b\n\n**Improvements, not yet done**\n- Walk cycle\n\n**What we did**\n- Made a scene');
  a.clearHistory(); assert.equal((await mine()).length, 1);
  a.clearNews(n[0].id); assert.equal((await mine()).length, 0); assert.equal((await new Assistant(dir).news()).length, 1);   // the lease is still there
  fs.utimesSync(f, new Date(), new Date(Date.now() + 5000)); assert.equal((await mine()).length, 1);
  a.clearNews(); assert.equal((await a.news()).length, 0);
  require('fs').rmSync(dir, { recursive: true }); console.log('ok feed');
})();
