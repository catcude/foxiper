const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Assistant } = require('./assistant');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'foxiper projects '));
try {
  const assistant = new Assistant(home);
  fs.mkdirSync(path.join(assistant.projects, 'lesson-plan'));
  fs.writeFileSync(path.join(assistant.projects, 'lesson-plan', 'README.md'), '# Lesson planning\nKeep the lessons accessible.');
  assert.deepEqual(assistant.listProjects(), [{ name: 'lesson-plan', selected: false }]);
  assistant.pushHistory('user', 'General question');
  const picked = assistant.selectProject('lesson-plan');
  assert.equal(picked.selected, 'lesson-plan');
  assert.equal(assistant.history.length, 0);
  assistant.pushHistory('user', 'Plan a unit');
  assert.match(assistant.projectContext(), /Keep the lessons accessible/);
  assistant.selectProject('');
  assert.equal(assistant.history[0].content, 'General question');
  assistant.selectProject('lesson-plan');
  assert.equal(assistant.history[0].content, 'Plan a unit');
  assert.equal(assistant.resolveProject('../outside'), '');
  const restored = new Assistant(home);
  assert.equal(restored.selectedProject, 'lesson-plan');
  assert.equal(restored.history[0].content, 'Plan a unit');
  assert.match(assistant.runTool('create_project_folder', { name: 'ideas' }), /^Created folder /);
  assert.ok(fs.statSync(path.join(assistant.projects, 'lesson-plan', 'ideas')).isDirectory());
  assert.match(assistant.runTool('create_project_folder', { name: 'ideas' }), /^Error: the folder already exists:/);
  assert.match(assistant.runTool('create_project_folder', { name: '../outside' }), /^Error:/);
  assistant.selectProject('');
  assert.match(assistant.runTool('create_project_folder', { name: 'general-ideas' }), /^Created folder /);
  assert.ok(fs.statSync(path.join(assistant.projects, 'general-ideas')).isDirectory());
} finally {
  fs.rmSync(home, { recursive: true, force: true });
}
