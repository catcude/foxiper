const assert = require('assert');
const { VoiceTurnBuffer } = require('./voice-turn');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  const turns = [];
  const buffer = new VoiceTurnBuffer(text => turns.push(text), 90);
  buffer.partial('I want');
  buffer.final('I want');
  await wait(45);
  assert.deepEqual(turns, [], 'a brief pause must not finish the turn');
  buffer.partial('a folder');
  await wait(45);
  assert.deepEqual(turns, [], 'new speech after a pause must keep the same turn open');
  buffer.final('a folder called ideas');
  await wait(110);
  assert.deepEqual(turns, ['I want a folder called ideas']);

  buffer.partial('cancel this');
  buffer.clear();
  await wait(110);
  assert.equal(turns.length, 1, 'cleared speech must not be sent');
  console.log('ok voice turns');
})().catch(error => { console.error(error); process.exitCode = 1; });
