// Run: node test_ideas.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Assistant } = require('./assistant');

(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'foxiper-ideas-'));
  const assistant = new Assistant(home);
  assistant.openIdeaDocument = ({ path: file }) => `Opened ${file} for test.`;
  const summary = 'A local idea journal helps capture and develop creative concepts.';
  const prompts = [];
  assistant.complete = async (system) => {
    prompts.push(system);
    if (prompts.length === 1) return '# A Local Idea Journal\n\nA private journal to capture small ideas, connect related concepts, and choose one next step.';
    if (prompts.length === 2) return summary;
    return `VERDICT: A clear idea is taking shape.\nWORKING: The journal can keep ideas in one private place.\nGAP: The next step is unclear | QUOTE: "${summary}" | FIX: Pick one feature for a first version.\nDIRECTION: Try the journal with a week of ideas.`;
  };

  const saved = await assistant.createIdea('Make a private journal that captures quick ideas and helps me develop them.');
  assert.ok(saved.file.endsWith('.docx'));
  assert.ok(fs.existsSync(saved.file));
  assert.match(saved.opened, /Opened .* for test/);
  assert.equal(path.dirname(saved.file), fs.realpathSync(path.join(assistant.projects, 'ideas')));
  assert.match(fs.readFileSync(saved.summaryPath, 'utf8'), /A Local Idea Journal/);
  const pending = await assistant.staleInsights();
  const ideaSummary = pending.find(item => item.rel === 'ideas');
  assert.ok(ideaSummary);
  const review = await assistant.makeInsight(ideaSummary);
  assert.ok(fs.existsSync(review.file));
  assert.equal((await assistant.staleInsights()).some(item => item.rel === 'ideas'), false);
  assert.equal(prompts.length, 3);
  fs.rmSync(home, { recursive: true, force: true });
  console.log('ok ideas');
})().catch(error => { console.error(error); process.exit(1); });
