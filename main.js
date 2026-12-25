const { app, BrowserWindow, ipcMain, shell, screen, Tray, Menu, nativeImage, Notification, clipboard } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { Assistant, parseReminder } = require('./assistant');
const { readFileText, readFolder, findPath } = require('./files');
const { runSuper, codexAvailable, looksComplex, codexMissing } = require('./super');
const { Brainstorm } = require('./brainstorm');
const { VoiceTurnBuffer } = require('./voice-turn');
const { openRealEstate } = require('./real-estate');
const { spawn } = require('child_process');

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
app.setName('Foxiper');

// Her folder on the desktop: data/ (hers), drafts/, insights/ and projects/ (read-only to her).
const HOME = process.env.FOXIPER_HOME || path.join(os.homedir(), 'Desktop', 'Foxiper');

// Her card: the animation (16:9) with a strip above it for the speech bubble.
const CLIP_W = 640, CLIP_H = 360, TOP = 72, PAD = 24;
let W, H, HIT;
function applyScale(s) {
  s = Math.max(0.3, Math.min(1, +s || 0.5));
  const cw = Math.round(CLIP_W * s), ch = Math.round(CLIP_H * s);
  W = cw + PAD; H = ch + TOP;
  HIT = { x: PAD / 2, y: TOP, w: cw, h: ch };
  return s;
}

let fairyWin, chatWin, tray, brain, brainstorm;
let voiceProc = null, voiceActiveUntil = 0, speechOutputCount = 0, voiceMutedUntil = 0, voiceResumeTimer = null;
let clearPendingVoice = () => {};
let voiceStatus = { state: 'starting' };
let voiceStartTimer = null;
let pos = { x: 0, y: 0 }, hovering = false, announceUntil = 0, quitting = false, covered = false, lastWalkAway = 0, walkMotion = null;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const workArea = () => screen.getDisplayNearestPoint({ x: Math.round(pos.x + W / 2), y: Math.round(pos.y + H / 2) }).workArea;
const sendFairy = (ch, data) => { if (fairyWin && !fairyWin.isDestroyed()) fairyWin.webContents.send(ch, data); };
const sendChat = (ch, data) => { if (chatWin && !chatWin.isDestroyed()) chatWin.webContents.send(ch, data); };
function sendChatWhenReady(ch, data) {
  const target = chatWin;
  if (!target || target.isDestroyed()) return;
  const deliver = () => { if (chatWin === target && !target.isDestroyed()) target.webContents.send(ch, data); };
  if (target.webContents.isLoading()) target.webContents.once('did-finish-load', deliver);
  else deliver();
}
function setVoiceStatus(status) {
  if (voiceStatus.state === status.state && voiceStatus.message === status.message) return;
  voiceStatus = status;
  sendChat('chat:voice', status);
}
function updateCovered() {
  // The fairy is a true desktop-level window, so normal app windows cover her naturally.
  // Keep her animation alive in uncovered parts of the desktop.
  covered = false;
  sendFairy('fairy:covered', covered);
}

function greeting() {
  const n = brain.config.userName;
  const opts = ['Hi!', 'Hi there!', 'Hello!', n ? `Oh! Hi ${n}!` : 'Oh! Hi!', 'Click me to chat'];
  return opts[Math.floor(Math.random() * opts.length)];
}
// clip: which animation plays with the bubble ('power-up' friendly, 'roar' for reminders)
function announce(text, ms = 10000, clip = 'power-up') {
  announceUntil = Date.now() + ms;
  sendFairy('fairy:say', { text, ms, clip });
}

// ---------------------------------------------------------------- windows
// Poll the global pointer: desktop-level windows do not receive mouse input on macOS.
function walkAwayFrom(cursor, bounds) {
  if (!fairyWin || fairyWin.isDestroyed()) return;
  const wa = screen.getDisplayNearestPoint({ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }).workArea;
  const cx = bounds.x + bounds.width / 2, cy = bounds.y + bounds.height / 2;
  let dx = cx - cursor.x, dy = cy - cursor.y;
  let length = Math.hypot(dx, dy);
  if (length < 1) { dx = cx < wa.x + wa.width / 2 ? 1 : -1; dy = 0; length = 1; }
  dx /= length; dy /= length;
  const maxX = wa.x + wa.width - W, maxY = wa.y + wa.height - H;
  let x = clamp(Math.round(bounds.x + dx * (W + 80)), wa.x, maxX);
  let y = clamp(Math.round(bounds.y + dy * (H + 60)), wa.y, maxY);
  if (x === bounds.x && y === bounds.y) {
    x = clamp(Math.round(bounds.x - dx * (W + 80)), wa.x, maxX);
    y = clamp(Math.round(bounds.y - dy * (H + 60)), wa.y, maxY);
  }
  walkMotion = { from: { x: bounds.x, y: bounds.y }, to: { x, y }, start: Date.now(), duration: 1250 };
  lastWalkAway = Date.now();
  sendFairy('fairy:walk-away');
}
function tick() {
  if (!fairyWin || fairyWin.isDestroyed()) return;
  const b = fairyWin.getBounds();
  pos = { x: b.x, y: b.y };                                     // she can be dragged
  const c = screen.getCursorScreenPoint();
  if (walkMotion) {
    const t = clamp((Date.now() - walkMotion.start) / walkMotion.duration, 0, 1);
    const eased = t * t * (3 - 2 * t);
    fairyWin.setPosition(Math.round(walkMotion.from.x + (walkMotion.to.x - walkMotion.from.x) * eased), Math.round(walkMotion.from.y + (walkMotion.to.y - walkMotion.from.y) * eased));
    if (t >= 1) walkMotion = null;
  }
  const radius = 150;
  const near = c.x >= b.x - radius && c.x <= b.x + b.width + radius && c.y >= b.y - radius && c.y <= b.y + b.height + radius;
  if (near && Date.now() - lastWalkAway > 2400) walkAwayFrom(c, b);
}

function createFairy() {
  applyScale(brain.config.fairyScale);
  const wa = screen.getPrimaryDisplay().workArea;
  const saved = brain.config.cardPos;
  const onScreen = saved && screen.getDisplayNearestPoint(saved).workArea;
  pos = onScreen ? { x: clamp(saved.x, onScreen.x - 40, onScreen.x + onScreen.width - W + 40), y: clamp(saved.y, onScreen.y, onScreen.y + onScreen.height - H + 20) }
    : { x: wa.x + wa.width - W - 20, y: wa.y + wa.height - H - 10 };
  fairyWin = new BrowserWindow({
    width: W, height: H, x: Math.round(pos.x), y: Math.round(pos.y),
    type: process.platform === 'darwin' ? 'desktop' : undefined,
    transparent: true, frame: false, resizable: false, hasShadow: false,
    // Keep her at the normal desktop layer. Open app windows should cover her.
    skipTaskbar: true, alwaysOnTop: false, focusable: true, show: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  fairyWin.setAlwaysOnTop(false);
  if (process.platform === 'darwin') fairyWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  fairyWin.setIgnoreMouseEvents(true);
  fairyWin.loadFile('fairy.html');
  fairyWin.once('ready-to-show', () => fairyWin.showInactive());
  let saveT; fairyWin.on('move', () => {                        // remember where she was left
    clearTimeout(saveT);
    saveT = setTimeout(() => { const b = fairyWin.getBounds(); brain.config.cardPos = { x: b.x, y: b.y }; brain.write('config.json', brain.config); }, 600);
  });
  setInterval(tick, 100);
}

function openChat(showSettings = false) {
  if (chatWin && !chatWin.isDestroyed()) {
    const wa = workArea();
    const cw = Math.round(wa.width / 3);
    chatWin.setBounds({ x: wa.x + wa.width - cw, y: wa.y, width: cw, height: wa.height });
    chatWin.show(); chatWin.focus(); sendFairy('fairy:chat', true);
    if (showSettings) sendChat('chat:settings');
    return;
  }
  const wa = workArea();
  const cw = Math.round(wa.width / 3), ch = wa.height;
  const x = wa.x + wa.width - cw, y = wa.y;
  chatWin = new BrowserWindow({
    width: cw, height: ch, x, y, minWidth: 420, minHeight: 360,
    frame: false, transparent: true, backgroundColor: '#00000000', show: false,
    title: brain.config.botName,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  chatWin.loadFile('chat.html');
  chatWin.webContents.once('did-finish-load', () => sendChat('chat:voice', voiceStatus));
  chatWin.once('ready-to-show', () => { chatWin.show(); if (showSettings) sendChat('chat:settings'); });
  chatWin.on('close', e => { if (!quitting) { e.preventDefault(); chatWin.hide(); } });
  for (const ev of ['hide', 'minimize']) chatWin.on(ev, () => { sendFairy('fairy:chat', false); updateCovered(); });
  for (const ev of ['show', 'restore']) chatWin.on(ev, () => { sendFairy('fairy:chat', true); updateCovered(); });
}

function menu() {
  return Menu.buildFromTemplate([
    { label: `Talk to ${brain.config.botName}`, click: () => openChat() },
    { label: 'Settings…', click: () => openChat(true) },
    { label: 'Open the Foxiper folder', click: () => shell.openPath(HOME) },
    { label: 'Move her to the corner', click: () => { const wa = screen.getPrimaryDisplay().workArea; fairyWin.setPosition(wa.x + wa.width - W - 20, wa.y + wa.height - H - 10); } },
    { type: 'separator' },
    { label: 'Start when my computer starts', type: 'checkbox', checked: app.getLoginItemSettings(loginArgs()).openAtLogin,
      click: m => app.setLoginItemSettings({ openAtLogin: m.checked, ...loginArgs() }) },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]);
}
// When run via `npm start` the executable is Electron itself, so pass the app folder as an argument.
function loginArgs() { return app.isPackaged ? {} : { path: process.execPath, args: [app.getAppPath()] }; }

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png'));
  tray = new Tray(icon.resize({ width: 18, height: 18 }));
  tray.setToolTip(brain.config.botName);
  tray.on('click', () => openChat());
  tray.setContextMenu(menu());
}
const refreshTray = () => { if (tray) { tray.setToolTip(brain.config.botName); tray.setContextMenu(menu()); } };

// ---------------------------------------------------------------- reminders & check-in
function tellEverywhere(bubble, msg, title, clip) {
  announce(bubble, 15000, clip);
  if (Notification.isSupported()) new Notification({ title, body: msg }).show();
  brain.pushHistory('assistant', msg);
  sendChat('chat:system', msg);
}
function checkReminders() {
  for (const r of brain.popDueReminders()) tellEverywhere('⏰ ' + r.text, `⏰ Reminder: ${r.text}`, `${brain.config.botName} reminder`, 'roar');
  const hello = brain.checkinDue();
  if (hello) tellEverywhere(hello.split('\n')[0] + (hello.includes('\n') ? ' Click me for today’s list.' : ''), hello, brain.config.botName, 'power-up');
}

// One model job at a time: chat and insights take turns.
let chain = Promise.resolve();
function exclusive(fn) { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; }
let pending = 0;
function setBusy(delta) { pending += delta; sendFairy('fairy:busy', pending > 0); }

// ---------------------------------------------------------------- insights
// Writes an insight for every summary that has none or changed. Automatic runs do one per minute and don't retry
// a summary that failed until it changes; the Insights button does everything and retries.
const failed = new Map();                                       // summary path -> mtime when it failed
let insightsRunning = false;
async function runInsights(manual) {
  if (insightsRunning) return { running: true };
  insightsRunning = true;
  try {
    let todo = (await brain.staleInsights()).filter(t => manual || failed.get(t.path) !== fs.statSync(t.path).mtimeMs);
    if (!manual) todo = todo.slice(0, 1);
    let errMsg = '';
    for (const t of todo) {
      setBusy(1);
      try {
        const { dropped } = await exclusive(() => brain.makeInsight(t));
        failed.delete(t.path);
        sendChat('feed:updated');
        announce(`💡 New insight on ${t.rel}`, 8000);
        if (dropped) console.log(`insight ${t.rel}: ${dropped} gap(s) dropped for quoting text that isn't in the summary`);
      } catch (e) { failed.set(t.path, fs.statSync(t.path).mtimeMs); errMsg = e.message; }
      finally { setBusy(-1); }
    }
    if (errMsg && manual) sendChat('chat:system', `I couldn't write an insight: ${errMsg}`);
    sendChat('feed:updated');
    return { count: todo.length, error: errMsg };
  } finally { insightsRunning = false; }
}

async function attachFile(filePath, name) {
  const text = fs.statSync(filePath).isDirectory() ? readFolder(filePath) : await readFileText(filePath, name);
  const info = brain.attach(name || path.basename(filePath), text);
  sendChat('chat:attached', info);
  return info;
}

// ---------------------------------------------------------------- IPC
ipcMain.handle('fairy:covered', () => covered);
ipcMain.on('fairy:click', () => { sendFairy('fairy:hover', { on: false }); openChat(); });
ipcMain.on('fairy:menu', () => menu().popup({ window: fairyWin }));
ipcMain.on('chat:close', () => chatWin && chatWin.hide());
ipcMain.on('chat:minimize', () => chatWin && chatWin.minimize());
ipcMain.handle('chat:history', () => brain.history.slice(-60));
ipcMain.handle('voice:active', (_e, active) => {
  voiceActiveUntil = active ? Date.now() + 60000 : 0;
  if (active && voiceStatus.state === 'error') startVoiceListener();
  return voiceStatus;
});
ipcMain.handle('voice:status', () => voiceStatus);
ipcMain.handle('projects:list', () => ({ selected: brain.selectedProject, projects: brain.listProjects() }));
ipcMain.handle('projects:select', (_e, name) => brain.selectProject(name));
ipcMain.handle('brainstorm:start', async () => {
  if (!await codexAvailable()) return { ok: false, error: codexMissing };
  try { return { ok: true, ...brainstorm.begin() }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('brainstorm:finish', async () => {
  try { return await brainstorm.finish(); }
  catch (e) { return { error: e.message }; }
});
ipcMain.handle('feed:get', () => brain.news());
ipcMain.handle('feed:clear', (_e, id) => { brain.clearNews(id); return brain.news(); });
ipcMain.handle('insights:run', () => runInsights(true));
ipcMain.handle('insights:open', () => shell.openPath(brain.insightsDir));         // '' on success, else an error message
ipcMain.handle('ideas:create', async (_e, rawIdea) => {
  setBusy(1);
  try {
    const result = await exclusive(async () => {
      const saved = await brain.createIdea(rawIdea);
      const task = (await brain.staleInsights()).find(t => t.rel === 'ideas');
      if (!task) throw new Error('The idea document and summary were saved, but Foxiper could not find the summary to review.');
      const review = await brain.makeInsight(task);
      return { ...saved, insightFile: review.file };
    });
    sendChat('feed:updated');
    return { ok: true, ...result };
  } catch (error) { return { ok: false, error: error.message }; }
  finally { setBusy(-1); }
});
ipcMain.handle('realestate:open', event => {
  if (!chatWin || event.sender !== chatWin.webContents || event.senderFrame !== chatWin.webContents.mainFrame) {
    return { ok: false, error: 'Open Foxiper Real Estate from the chatbox.' };
  }
  return openRealEstate();
});
ipcMain.handle('lessonplan:open', async () => {
  const appPath = path.join(os.homedir(), 'Applications', 'Lesson Planner.app');
  if (!fs.existsSync(appPath)) return { ok: false, error: 'Lesson Planner is not installed yet. Build it from Foxiper/projects/foxiperLP first.' };
  try {
    const plannerHome = path.join(os.homedir(), 'Documents', 'Lesson Planner');
    fs.mkdirSync(plannerHome, { recursive: true });
    fs.writeFileSync(path.join(plannerHome, '.open-sample-from-foxiper'), 'open sample\n');
    // The marker is the reliable handoff to either a fresh app or the existing
    // single-instance process. Wait only until LaunchServices accepts the open
    // request, never until the planner itself exits.
    await new Promise((resolve, reject) => {
      const child = spawn('/usr/bin/open', ['-n', '-a', appPath], { stdio: 'ignore', detached: true });
      child.once('error', reject);
      child.once('spawn', () => { child.unref(); resolve(); });
    });
    return { ok: true };
  } catch (error) { return { ok: false, error: error.message }; }
});
ipcMain.handle('clip:copy', (_e, text) => { clipboard.writeText(String(text)); return true; });
ipcMain.handle('chat:clear', () => { brain.clearHistory(); return true; });
ipcMain.handle('cfg:get', () => brain.config);
ipcMain.handle('fairy:getScale', () => applyScale(brain.config.fairyScale));
ipcMain.handle('cfg:save', (_e, cfg) => {
  const oldScale = brain.config.fairyScale;
  brain.saveConfig(cfg);
  if (fairyWin && +brain.config.fairyScale !== +oldScale) {
    const b = fairyWin.getBounds(), bottom = b.y + b.height, right = b.x + b.width;     // keep her corner where it was
    const s = applyScale(brain.config.fairyScale);
    fairyWin.setBounds({ x: right - W, y: bottom - H, width: W, height: H });
    sendFairy('fairy:scale', s);
  }
  refreshTray();
  return brain.status();
});
ipcMain.handle('file:attach', async (_e, p) => { try { return await attachFile(p); } catch (e) { return { error: e.message }; } });
ipcMain.handle('file:detach', () => { brain.detach(); return true; });
ipcMain.handle('file:current', () => brain.attachment ? { name: brain.attachment.name, truncated: brain.attachment.truncated } : null);
ipcMain.handle('models:list', (_e, cfg) => brain.listModels({ ...brain.config, ...cfg }));
ipcMain.handle('mem:get', () => brain.memory);
ipcMain.handle('mem:delete', (_e, id) => { brain.deleteMemory(id); return brain.memory; });
ipcMain.handle('status:get', () => brain.status());
// ---------------------------------------------------------------- Code with Foxiper (Codex)
let superProc = null;
async function superChat(text) {
  if (superProc) return { error: 'Code with Foxiper is still working on the last request. Wait for it, or press Stop building.' };
  const projectKey = brain.selectedProject ? encodeURIComponent(brain.selectedProject) : 'general';
  const sessionFile = `super-${projectKey}.json`;
  const projectRoot = brain.selectedProject ? path.join(brain.projects, brain.selectedProject) : brain.projects;
  if (/^\/new\b/i.test(text.trim())) { brain.write(sessionFile, {}); return { text: 'Fresh start! The next thing you ask Code with Foxiper begins a new conversation.' }; }
  setBusy(1);
  try {
    const id = brain.read(sessionFile, {}).id || null;
    const c = brain.config, cache = path.join(brain.projects, '.cache');      // keeps npm/pip downloads inside the folder Codex may write to
    const r = await runSuper(text, {
      projects: projectRoot, sessionId: id, network: c.superNetwork !== false, sandbox: c.superSandbox || 'workspace-write', model: c.superModel || '',
      env: { npm_config_cache: path.join(cache, 'npm'), PIP_CACHE_DIR: path.join(cache, 'pip'), XDG_CACHE_HOME: cache },
      onSay: d => sendChat('chat:delta', d), onStep: s => sendChat('chat:progress', s), onProc: p => { superProc = p; },
    });
    brain.write(sessionFile, { id: r.sessionId });
    brain.pushHistory('user', text, { local: true, super: true });
    brain.pushHistory('assistant', r.reply, { local: true, super: true });
    if (!(chatWin && chatWin.isVisible())) announce('Code with Foxiper finished! Click me.', 12000);
    return { text: r.reply };
  } catch (e) {
    if (e.sessionId === null) brain.write(sessionFile, {});                   // a dead session starts over next time
    return { error: e.message };
  } finally { superProc = null; setBusy(-1); }
}
ipcMain.handle('super:check', async () => process.platform !== 'darwin' ? { ok: false, error: 'Code with Foxiper only works on the Mac.' }
  : (await codexAvailable()) ? { ok: true } : { ok: false, error: codexMissing });
ipcMain.handle('super:stop', () => { if (superProc) superProc.kill(); return true; });

ipcMain.handle('chat:send', (_e, text, opts = {}) => {
  if (opts.super) return superChat(text);
  if (opts.brainstorm) return brainstormChat(text, !!opts.voice);
  // Too big for the everyday model: point her to Code with Foxiper instead of letting a small model fumble it.
  if (!opts.ask && !parseReminder(text) && looksComplex(text)) return { suggest: text, text: "That sounds like a big build, which is a job for **Code with Foxiper**. She uses Codex to build it right on your Mac. Want to switch?" };
  setBusy(1);
  return exclusive(async () => {
    try {
      // A typed file path gets read first. It's the user typing it, so it can be anywhere on this computer.
      const found = (/^\/(?!think\b)/i.test(text.trim()) || parseReminder(text)) ? null : findPath(text);
      if (found && !found.exists) return { error: `I can't find ${found.path}. Check the path, or put quotes around it.` };
      if (found) await attachFile(found.path);
      const voiceSince = opts.voice ? Date.now() - 60000 : 0;
      const reply = await brain.handle(text, d => sendChat('chat:delta', d), { fromFile: !!found, voiceSince });
      if (opts.voice) speak(reply);
      return { text: reply };
    }
    catch (e) { return { error: e.message }; }
  }).finally(() => setBusy(-1));
});

function speak(text) {
  const plain = String(text || '').replace(/```[\s\S]*?```/g, ' code block omitted ').replace(/[`*_#]/g, '').slice(0, 1800);
  if (!plain.trim()) return;
  clearPendingVoice();
  clearTimeout(voiceResumeTimer);
  voiceResumeTimer = null;
  speechOutputCount++;
  voiceMutedUntil = Infinity;
  if (voiceProc && !voiceProc.stdin.destroyed) voiceProc.stdin.write('PAUSE\n');
  let finished = false;
  const finish = hadError => {
    if (finished) return;
    finished = true;
    speechOutputCount = Math.max(0, speechOutputCount - 1);
    if (speechOutputCount) { voiceMutedUntil = Infinity; return; }
    voiceMutedUntil = hadError ? 0 : Infinity;
    voiceResumeTimer = setTimeout(() => {
      voiceResumeTimer = null;
      if (speechOutputCount) return;
      voiceMutedUntil = 0;
      if (voiceProc && !voiceProc.stdin.destroyed) voiceProc.stdin.write('RESUME\n');
    }, hadError ? 0 : 2200);
  };
  try {
    const p = spawn('/usr/bin/say', ['-v', 'Samantha', plain], { stdio: 'ignore' });
    p.once('error', () => finish(true));
    p.once('close', () => finish(false));
  } catch { finish(true); }
}
async function brainstormChat(text, voice = false) {
  setBusy(1);
  try { const result = await brainstorm.send(text, brain.projectContext()); if (voice) speak(result.text); return result; }
  catch (e) { return { error: e.message }; }
  finally { setBusy(-1); }
}

// ---------------------------------------------------------------- app lifecycle
app.whenReady().then(() => {
  brain = new Assistant(HOME);
  brainstorm = new Brainstorm(HOME);
  if (process.platform === 'darwin' && app.dock) app.dock.hide();
  startVoiceListener();
  createFairy();
  createTray();
  setInterval(checkReminders, 10000);
  checkReminders();
  brain.news().catch(() => {});                                 // so a summary is kept even if its file is deleted later
  setInterval(() => { if (brain.config.autoInsights && !pending) runInsights(false).catch(() => {}); }, 60000);
  setTimeout(() => { if (brain.config.autoInsights) runInsights(false).catch(() => {}); }, 15000);
});
app.on('second-instance', () => openChat());
app.on('before-quit', () => { quitting = true; clearTimeout(voiceResumeTimer); if (voiceProc) voiceProc.kill(); });

function startVoiceListener() {
  if (process.platform !== 'darwin') return;
  if (voiceProc) { voiceProc.kill(); voiceProc = null; }
  clearTimeout(voiceStartTimer);
  const helper = app.isPackaged ? path.join(process.resourcesPath, 'voice-listener') : path.join(__dirname, 'native', 'voice-listener');
  if (!fs.existsSync(helper)) {
    setVoiceStatus({ state: 'error', message: 'The on-device speech helper is missing. Rebuild Foxiper to enable wake listening.' });
    return;
  }
  setVoiceStatus({ state: 'starting' });
  voiceProc = spawn(helper, [], { stdio: ['pipe', 'pipe', 'pipe'] });
  const currentProc = voiceProc;
  voiceStartTimer = setTimeout(() => {
    if (voiceProc === currentProc && voiceStatus.state === 'starting') {
      setVoiceStatus({ state: 'error', message: 'macOS did not confirm microphone and speech access. Allow Foxiper under System Settings → Privacy & Security → Microphone and Speech Recognition, then click the mic to retry.' });
    }
  }, 20000);
  let pending = '';
  let wakeLatched = false;
  let lastSentSpeech = '', lastSentSpeechAt = 0;
  let voiceTurn;
  clearPendingVoice = () => voiceTurn?.clear();
  const sendVoiceText = text => {
    const clean = String(text || '').trim();
    if (!clean) return;
    clearTimeout(speechTimer); speechTimer = null; pendingSpeech = '';
    const normalized = clean.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (normalized && normalized === lastSentSpeech && Date.now() - lastSentSpeechAt < 5000) return;
    lastSentSpeech = normalized; lastSentSpeechAt = Date.now();
    voiceActiveUntil = Date.now() + 60000;
    sendChatWhenReady('chat:voice', { text: clean });
  };
  voiceTurn = new VoiceTurnBuffer(sendVoiceText, 4500);
  const greetFromWake = () => {
    voiceActiveUntil = Date.now() + 60000;
    openChat();
    const name = brain?.config?.userName ? ` ${brain.config.userName}` : ' there';
    speak(`Hi${name}!`);
    // The chat window may be opening for the first time. Queue the wake event
    // until its renderer is loaded so it can turn voice chat on after greeting.
    sendChatWhenReady('chat:voice', { wake: true, text: '' });
  };
  voiceProc.stdout.setEncoding('utf8');
  voiceProc.stderr.setEncoding('utf8');
  voiceProc.stderr.on('data', chunk => console.error('Foxiper voice helper:', chunk.trim()));
  voiceProc.on('error', error => setVoiceStatus({ state: 'error', message: `The on-device speech helper could not start: ${error.message}` }));
  voiceProc.stdout.on('data', chunk => {
    pending += chunk;
    const lines = pending.split(/\r?\n/); pending = lines.pop() || '';
    for (const line of lines) {
      if (line === 'READY') { clearTimeout(voiceStartTimer); setVoiceStatus({ state: 'ready' }); continue; }
      if (line.startsWith('ERROR\t')) { clearTimeout(voiceStartTimer); setVoiceStatus({ state: 'error', message: line.slice(6) }); continue; }
      if (line.startsWith('LEVEL\t')) { sendChat('chat:voice', { level: Number(line.slice(6)) || 0 }); continue; }
      const partial = line.startsWith('PARTIAL\t');
      if (!partial && !line.startsWith('TEXT\t')) continue;
      const text = line.slice(partial ? 8 : 5).trim();
      // macOS say plays through the same speakers the microphone hears. Drop
      // recognition while Foxiper is speaking and briefly afterwards, so her
      // own reply cannot become the next user turn.
      if (speechOutputCount || Date.now() < voiceMutedUntil) {
        clearPendingVoice();
        wakeLatched = false;
        continue;
      }
      if (text) sendChat('chat:voice', { transcript: text });
      const wake = text.match(/^\s*(?:hey[\s,.:;!?\-]+)?hi[\s,.:;!?\-]+(?:foxiper|foxy|fox[\s-]+zipper|fuck[\s-]+sipper|fuck[\s-]+zipper|fox)\b[\s,:.!?;—\-]*(.*)$/i);
      if (partial) {
        if (wake) {
          if (!wakeLatched) { wakeLatched = true; greetFromWake(); }
          if (wake[1]) voiceTurn.partial(wake[1]);
          else clearPendingVoice();
        } else if (Date.now() < voiceActiveUntil) voiceTurn.partial(text);
        continue;
      }
      if (wake) {
        clearPendingVoice();
        if (!wakeLatched) greetFromWake();
        wakeLatched = false;
        if (wake[1]) voiceTurn.final(wake[1]);
      } else if (Date.now() < voiceActiveUntil) {
        wakeLatched = false;
        voiceTurn.final(text);
      } else wakeLatched = false;
    }
  });
  voiceProc.on('exit', (code, signal) => {
    clearTimeout(voiceStartTimer);
    voiceProc = null;
    if (!quitting && voiceStatus.state !== 'error') setVoiceStatus({ state: 'error', message: `The on-device speech helper stopped${signal ? ` (${signal})` : ` (exit ${code})`}.` });
  });
}
// If the graphics process restarts, her card stays blank, so load her again.
app.on('child-process-gone', (_e, d) => {
  if (d.type !== 'GPU' || quitting || !fairyWin || fairyWin.isDestroyed()) return;
  setTimeout(() => {
    if (fairyWin.isDestroyed()) return;
    fairyWin.webContents.once('did-finish-load', () => { sendFairy('fairy:chat', !!(chatWin && chatWin.isVisible())); sendFairy('fairy:busy', pending > 0); });
    fairyWin.webContents.reload();
  }, 1000);
});
app.on('window-all-closed', e => e.preventDefault && e.preventDefault());
