const assert = require('assert/strict');
const { openRealEstate } = require('./real-estate');

(async () => {
  const home = '/tmp/foxiper user';
  const userApp = `${home}/Applications/Foxiper Real Estate.app`;
  const systemApp = '/Applications/Foxiper Real Estate.app';
  const calls = [];
  const run = (command, args, options, done) => { calls.push({ command, args }); done(null); };
  assert.deepEqual(await openRealEstate({ home, exists: () => true, run }), { ok: true });
  assert.deepEqual(calls.pop(), { command: '/usr/bin/open', args: ['-a', userApp] });
  assert.deepEqual(await openRealEstate({ home, exists: file => file === systemApp, run }), { ok: true });
  assert.deepEqual(calls.pop().args, ['-a', systemApp]);
  const missing = await openRealEstate({ home, exists: () => false, run });
  assert.equal(missing.ok, false);
  assert.match(missing.error, /install-real-estate.command/);
  assert.equal(calls.length, 0);
  const failed = await openRealEstate({ home, exists: () => true, run: (_c, _a, _o, done) => done(new Error('open failed')) });
  assert.equal(failed.ok, false);
  console.log('ok real estate launcher');
})().catch(error => { console.error(error); process.exitCode = 1; });
