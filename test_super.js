// Run: node test_super.js   (uses a fake `codex`, so it needs no sign-in or network)
const assert = require('assert'), EventEmitter = require('events');
const { runSuper, buildArgs, readEvent, looksComplex, codexAvailable } = require('./super');

// what should be handed to Super Foxiper, and what Qwen can keep
for (const t of ['build me a website for my bakery', 'Can you create an app that tracks my plants?', 'write a script to rename my photos', 'install ffmpeg', 'fix my code, it has a bug'])
  assert.ok(looksComplex(t), t);
for (const t of ['draft a letter to my landlord', 'remind me to call mom', 'what is on my calendar', 'make a budget spreadsheet for March', 'write a report on sleep', '/think build a website'])
  assert.ok(!looksComplex(t), t);

// the command line: exec flags first, then resume <id>, then the prompt last
const a = buildArgs({ projects: '/p', sessionId: 'S1', prompt: 'hi' });
assert.deepEqual(a.slice(0, 7), ['exec', '--json', '--skip-git-repo-check', '--sandbox', 'workspace-write', '-C', '/p']);
assert.deepEqual(a.slice(-3), ['resume', 'S1', 'hi']); assert.ok(a.includes('sandbox_workspace_write.network_access=true'));
assert.ok(!buildArgs({ projects: '/p', prompt: 'x', network: false }).includes('-c'));

assert.deepEqual(readEvent('{"type":"thread.started","thread_id":"T9"}'), { kind: 'session', id: 'T9' });
assert.equal(readEvent('{"type":"item.started","item":{"type":"command_execution","command":"bash -lc ls -la"}}').text, '⚙ ls -la');
assert.equal(readEvent('not json'), null); assert.equal(readEvent('{"type":"turn.started"}'), null);
assert.equal(readEvent('{"type":"turn.failed","error":{"message":"boom"}}').text, 'boom');

// a fake codex: replays lines, then closes
const fake = (lines, code = 0, errText = '') => (cmd, args, opts) => {
  const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); p.kill = () => p.emit('close', null, 'SIGTERM'); p.args = args; p.opts = opts;
  setTimeout(() => { for (const l of lines) p.stdout.emit('data', l + '\n'); if (errText) p.stderr.emit('data', errText); p.emit('close', code, null); }, 5);
  return p;
};
const ok = [JSON.stringify({ type: 'thread.started', thread_id: 'T1' }), JSON.stringify({ type: 'item.started', item: { type: 'command_execution', command: 'mkdir plants' } }),
  JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'I made your plant tracker.' } }), JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Open plants/index.html.' } }),
  JSON.stringify({ type: 'turn.completed', usage: {} })];

(async () => {
  const said = [], steps = []; let seen;
  const r = await runSuper('make a plant app', { projects: '/p', spawnFn: (c, a, o) => (seen = fake(ok)(c, a, o)), launch: x => ['codex', x], onSay: d => said.push(d), onStep: s => steps.push(s) });
  assert.equal(r.sessionId, 'T1'); assert.equal(r.reply, 'I made your plant tracker.\n\nOpen plants/index.html.');
  assert.equal(said.join(''), r.reply); assert.deepEqual(steps, ['⚙ mkdir plants']);
  assert.match(seen.args.at(-1), /not a programmer[\s\S]*make a plant app/);            // first message carries the instructions
  await runSuper('add a watering reminder', { projects: '/p', sessionId: 'T1', spawnFn: (c, a, o) => (seen = fake(ok)(c, a, o)), launch: x => ['codex', x] });
  assert.equal(seen.args.at(-1), 'add a watering reminder'); assert.ok(seen.args.includes('resume'));   // later ones just continue the session
  await assert.rejects(runSuper('x', { projects: '/p', spawnFn: fake([JSON.stringify({ type: 'error', message: 'Not logged in: 401' })], 1), launch: x => ['codex', x] }), /codex login/);
  await assert.rejects(runSuper('x', { projects: '/p', spawnFn: fake([], 127, 'zsh: command not found: codex'), launch: x => ['codex', x] }), /npm install -g @openai\/codex/);
  const slow = (c, a, o) => { const p = fake([], 0)(c, a, o); return p; };
  const stoppable = runSuper('x', { projects: '/p', spawnFn: (c, a, o) => { const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); p.kill = () => p.emit('close', null, 'SIGTERM'); setTimeout(() => p.kill(), 5); return p; }, launch: x => ['codex', x] });
  assert.equal((await stoppable).stopped, true);                                           // Stop building
  assert.equal(await codexAvailable({ spawnFn: fake([], 0), launch: x => ['codex', x] }), true);
  assert.equal(await codexAvailable({ spawnFn: fake([], 127), launch: x => ['codex', x] }), false);
  console.log('ok super');
})().catch(e => { console.error(e); process.exit(1); });
