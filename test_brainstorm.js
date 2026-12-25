const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Brainstorm } = require('./brainstorm');

(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'foxiper-brainstorm-'));
  const calls = [];
  const run = async (prompt, options) => {
    calls.push({ prompt, options });
    return { sessionId: 'chatgpt-thread-1', reply: calls.length === 3 ? '## Idea\n\nNext step.' : `Reply ${calls.length}` };
  };
  try {
    const chat = new Brainstorm(home, run);
    chat.begin();
    await chat.send('Help me explore this idea', 'Project notes');
    await chat.send('What should I do next?');
    assert.strictEqual(calls[0].options.network, false);
    assert.strictEqual(calls[0].options.sandbox, 'read-only');
    assert.match(calls[0].options.persona, /ChatGPT/);
    assert.match(calls[0].prompt, /Project notes/);
    assert.strictEqual(calls[1].options.sessionId, 'chatgpt-thread-1');
    assert.strictEqual(chat.session.messages.length, 4);
    const id = chat.session.id;
    const finished = await chat.finish();
    const saved = fs.readFileSync(path.join(home, 'brainstorm', id, 'SUMMARY.md'), 'utf8');
    assert.match(saved, /Idea/);
    assert.match(finished.text, /SUMMARY\.md/);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
  console.log('ok brainstorm');
})().catch(error => { console.error(error); process.exit(1); });
