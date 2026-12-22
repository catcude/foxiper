// Run: node test_paths.js
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { findPath, readFolder, findLogProblems } = require('./files');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foxiper test ')), f = path.join(dir, 'my log.txt');
fs.writeFileSync(f, 'x');
assert.deepEqual(findPath(`triage ${f} and tell me what matters`), { path: f, exists: true });
assert.deepEqual(findPath(`what is in "${f}"?`), { path: f, exists: true });
assert.deepEqual(findPath(`look at ${f}.`), { path: f, exists: true });
assert.deepEqual(findPath(`sort ${dir}`), { path: dir, exists: true });
assert.equal(findPath('read C:\\nope\\missing.txt please').exists, false);
assert.equal(findPath('open \\\\server\\share\\a.txt'), null);
assert.equal(findPath('what is the ratio a:b, see https://x.com/a'), null);
assert.match(readFolder(dir), /1 items[\s\S]*my log\.txt/);
fs.rmSync(dir, { recursive: true });
const log = Array.from({ length: 30 }, (_, i) => `2026-12-15 08:00:${10 + i} ${i % 10 === 5 ? `ERROR charge failed (order ${i})` : i === 7 ? 'WARN cert expires' : 'INFO ok'}`).join('\n');
const found = findLogProblems(log);
assert.equal(found.total, 4);
assert.equal(found.list.length, 2);                       // the three failed charges are one group
assert.match(found.list[0], /3 times.*order 25/);
assert.equal(findLogProblems('Dear team,\nthe error was mine.\n'.repeat(20)), null);
console.log('ok');
