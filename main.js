const { app, BrowserWindow, ipcMain, shell, screen, Tray, Menu, nativeImage, Notification, clipboard } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { Assistant, parseReminder } = require('./assistant');
const { readFileText, readFolder, findPath } = require('./files');
const { watchWindows } = require('./desktopwatch');
const { runSuper, codexAvailable, looksComplex, codexMissing } = require('./super');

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

let fairyWin, chatWin, tray, brain;
let pos = { x: 0, y: 0 }, hovering = false, announceUntil = 0, quitting = false, covered = false, stopWatch = () => {};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const workArea = () => screen.getDisplayNearestPoint({ x: Math.round(pos.x + W / 2), y: Math.round(pos.y + H / 2) }).workArea;
const sendFairy = (ch, data) => { if (fairyWin && !fairyWin.isDestroyed()) fairyWin.webContents.send(ch, data); };
const sendChat = (ch, data) => { if (chatWin && !chatWin.isDestroyed()) chatWin.webContents.send(ch, data); };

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
// She doesn't move on her own: hover is found by polling the cursor, since the transparent strip around the card
// ignores the mouse until it is over the card.
function tick() {
  if (!fairyWin || fairyWin.isDestroyed()) return;
  const b = fairyWin.getBounds();
  pos = { x: b.x, y: b.y };                                     // she can be dragged
  const c = screen.getCursorScreenPoint();
  const over = c.x >= b.x + HIT.x && c.x <= b.x + HIT.x + HIT.w && c.y >= b.y + HIT.y && c.y <= b.y + HIT.y + HIT.h;
  if (over === hovering) return;
  hovering = over;
  fairyWin.setIgnoreMouseEvents(!over);
  sendFairy('fairy:hover', over ? { on: true, text: greeting() } : { on: false });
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
    transparent: true, frame: false, resizable: false, hasShadow: false,
    skipTaskbar: true, alwaysOnTop: true, focusable: true, show: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  fairyWin.setAlwaysOnTop(true, 'screen-saver');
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
    chatWin.show(); chatWin.focus(); sendFairy('fairy:chat', true);
    if (showSettings) sendChat('chat:settings');
    return;
  }
  const wa = workArea();
  const cw = 390, ch = clamp(wa.height - 40, 420, 580);
  // above her if there is room, else beside her
  let x = clamp(Math.round(pos.x + W - cw), wa.x + 10, wa.x + wa.width - cw - 10);
  let y = Math.round(pos.y - ch - 2);                          // above her bubble strip, so a hello never covers the typing box
  if (y < wa.y + 10) { y = clamp(Math.round(pos.y + H - ch), wa.y + 10, wa.y + wa.height - ch - 10); x = clamp(Math.round(pos.x - cw - 8), wa.x + 10, wa.x + wa.width - cw - 10); }
  chatWin = new BrowserWindow({
    width: cw, height: ch, x, y, minWidth: 320, minHeight: 420,
    frame: false, transparent: true, backgroundColor: '#00000000', show: false,
    title: brain.config.botName,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  chatWin.loadFile('chat.html');
  chatWin.once('ready-to-show', () => { chatWin.show(); if (showSettings) sendChat('chat:settings'); });
  chatWin.on('close', e => { if (!quitting) { e.preventDefault(); chatWin.hide(); } });
  for (const ev of ['hide', 'minimize']) chatWin.on(ev, () => sendFairy('fairy:chat', false));
  for (const ev of ['show', 'restore']) chatWin.on(ev, () => sendFairy('fairy:chat', true));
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
ipcMain.handle('feed:get', () => brain.news());
ipcMain.handle('feed:clear', (_e, id) => { brain.clearNews(id); return brain.news(); });
ipcMain.handle('insights:run', () => runInsights(true));
ipcMain.handle('insights:open', () => shell.openPath(brain.insightsDir));         // '' on success, else an error message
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
// ---------------------------------------------------------------- Super Foxiper (Codex)
let superProc = null;
async function superChat(text) {
  if (superProc) return { error: 'Super Foxiper is still working on the last request. Wait for it, or press Stop building.' };
  if (/^\/new\b/i.test(text.trim())) { brain.write('super.json', {}); return { text: 'Fresh start! The next thing you ask Super Foxiper begins a new conversation.' }; }
  setBusy(1);
  try {
    const id = brain.read('super.json', {}).id || null;
    const c = brain.config, cache = path.join(brain.projects, '.cache');      // keeps npm/pip downloads inside the folder Codex may write to
    const r = await runSuper(text, {
      projects: brain.projects, sessionId: id, network: c.superNetwork !== false, sandbox: c.superSandbox || 'workspace-write', model: c.superModel || '',
      env: { npm_config_cache: path.join(cache, 'npm'), PIP_CACHE_DIR: path.join(cache, 'pip'), XDG_CACHE_HOME: cache },
      onSay: d => sendChat('chat:delta', d), onStep: s => sendChat('chat:progress', s), onProc: p => { superProc = p; },
    });
    brain.write('super.json', { id: r.sessionId });
    brain.pushHistory('user', text, { local: true, super: true });
    brain.pushHistory('assistant', r.reply, { local: true, super: true });
    if (!(chatWin && chatWin.isVisible())) announce('Super Foxiper finished! Click me.', 12000);
    return { text: r.reply };
  } catch (e) {
    if (e.sessionId === null) brain.write('super.json', {});                   // a dead session starts over next time
    return { error: e.message };
  } finally { superProc = null; setBusy(-1); }
}
ipcMain.handle('super:check', async () => process.platform !== 'darwin' ? { ok: false, error: 'Super Foxiper only works on the Mac.' }
  : (await codexAvailable()) ? { ok: true } : { ok: false, error: codexMissing });
ipcMain.handle('super:stop', () => { if (superProc) superProc.kill(); return true; });

ipcMain.handle('chat:send', (_e, text, opts = {}) => {
  if (opts.super) return superChat(text);
  // Too big for the everyday model: point her to Super Foxiper instead of letting a small model fumble it.
  if (!opts.ask && !parseReminder(text) && looksComplex(text)) return { suggest: text, text: "That sounds like a big build, which is a job for **Super Foxiper**. She uses a much stronger builder and can create it right on your Mac. Want to switch?" };
  setBusy(1);
  return exclusive(async () => {
    try {
      // A typed file path gets read first. It's the user typing it, so it can be anywhere on this computer.
      const found = (/^\/(?!think\b)/i.test(text.trim()) || parseReminder(text)) ? null : findPath(text);
      if (found && !found.exists) return { error: `I can't find ${found.path}. Check the path, or put quotes around it.` };
      if (found) await attachFile(found.path);
      return { text: await brain.handle(text, d => sendChat('chat:delta', d), { fromFile: !!found }) };
    }
    catch (e) { return { error: e.message }; }
  }).finally(() => setBusy(-1));
});

// ---------------------------------------------------------------- app lifecycle
app.whenReady().then(() => {
  brain = new Assistant(HOME);
  if (process.platform === 'darwin' && app.dock) app.dock.hide();
  createFairy();
  createTray();
  // A program window is open: her animation switches off. Only the desktop showing: it plays.
  stopWatch = watchWindows(open => { covered = open; sendFairy('fairy:covered', open); });
  setInterval(checkReminders, 10000);
  checkReminders();
  brain.news().catch(() => {});                                 // so a summary is kept even if its file is deleted later
  setInterval(() => { if (brain.config.autoInsights && !pending) runInsights(false).catch(() => {}); }, 60000);
  setTimeout(() => { if (brain.config.autoInsights) runInsights(false).catch(() => {}); }, 15000);
});
app.on('second-instance', () => openChat());
app.on('before-quit', () => { quitting = true; stopWatch(); });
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
