import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, powerMonitor, session, shell } from 'electron';
import { dailyBackup, exportCsv, listBackups, manualBackup, restore } from '../core/backup.ts';
import { Desk } from '../core/desk.ts';
import { Model } from '../core/model/adapter.ts';
import { Store } from '../core/store.ts';
import { UserError, type Screen } from '../core/types.ts';
import { startHttp } from './http.ts';
import { READS, windowApi } from './ipc.ts';
import { platform } from './platform/index.ts';
import { loadSample } from './sample.ts';

const NAME = 'Foxiper Real Estate';
const IDLE_QUIT = 10 * 60_000;
// Overrides exist for development and tests only. The installed app ignores them.
const dev = !app.isPackaged;
const dataDir = (dev && process.env.FRE_DATA_DIR) || (process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support', NAME) : join(app.getPath('appData'), NAME));

app.setName(NAME);
for (const x of ['disable-component-update', 'disable-background-networking', 'disable-domain-reliability']) app.commandLine.appendSwitch(x);   // Chromium's own calls home
mkdirSync(dataDir, { recursive: true, mode: 0o700 });
app.setPath('userData', join(dataDir, 'window'));                 // Chromium's own files stay apart from hers

if (!app.requestSingleInstanceLock()) app.exit(0);                // a second copy hands over to the first and stops here
else main().catch(e => { dialog.showErrorBox(NAME, e instanceof Error ? e.message : 'The app couldn’t start.'); app.exit(1); });

async function main() {
  const backups = join(dataDir, 'backups'), runtime = join(dataDir, 'service.json');
  let win: BrowserWindow | null = null, lastUse = Date.now(), quitting = false;
  let pending: { screen: Screen; record: number | null } | null = null;
  const background = process.argv.includes('--background');
  const used = () => { lastUse = Date.now(); };

  let store = new Store(join(dataDir, 'desk.db'));
  const model = new Model(() => { const s = store.settings(); return { url: (dev && process.env.FRE_OLLAMA_URL) || s.modelUrl, model: s.modelName }; });
  const desk = new Desk(() => store, model);
  const os = platform(dataDir);
  const tell = (channel: 'changed' | 'go', data?: unknown) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data); };

  app.on('second-instance', (_e, argv) => { used(); if (!argv.includes('--background')) show(); });
  app.on('activate', () => show());
  app.on('window-all-closed', () => used());                       // stay up a little for Foxiper, then the idle check quits
  app.on('before-quit', () => { quitting = true; });
  await app.whenReady();

  if (process.platform !== 'darwin') { session.defaultSession.setSpellCheckerLanguages([]); session.defaultSession.setSpellCheckerEnabled(false); }   // the Mac has its own; elsewhere Chromium downloads a dictionary
  session.defaultSession.setPermissionRequestHandler((_w, _p, done) => done(false));
  session.defaultSession.setPermissionCheckHandler(() => false);

  function show(screen?: Screen, record: number | null = null) {
    used();
    if (screen) pending = { screen, record };
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.show(); win.focus();
      if (pending) { tell('go', pending); pending = null; }
      return;
    }
    win = new BrowserWindow({
      width: 1280, height: 840, minWidth: 760, minHeight: 560, title: NAME, show: false, backgroundColor: '#CFE6F5',
      titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
      webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: process.platform === 'darwin' },
    });
    const w = win;
    w.once('ready-to-show', () => w.show());
    w.on('closed', () => { if (win === w) win = null; });
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', e => e.preventDefault());
    w.webContents.on('context-menu', (_e, p) => {
      if (!p.isEditable && !p.selectionText) return;
      Menu.buildFromTemplate([
        ...p.dictionarySuggestions.map(x => ({ label: x, click: () => w.webContents.replaceMisspelling(x) })), ...(p.dictionarySuggestions.length ? [{ type: 'separator' as const }] : []),
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' },
      ]).popup({ window: w });
    });
    if (dev && process.env.ELECTRON_RENDERER_URL) void w.loadURL(process.env.ELECTRON_RENDERER_URL);
    else void w.loadFile(join(import.meta.dirname, '../renderer/index.html'));
  }

  // ---- the window's actions
  const api = windowApi({
    desk, model,
    copy: text => clipboard.writeText(text),
    async email(to, subject, body, bcc = []) {
      const url = `mailto:${encodeURIComponent(to)}?${bcc.length ? `bcc=${bcc.map(encodeURIComponent).join(',')}&` : ''}subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`;
      await shell.openExternal(url);
    },
    listBackups: () => listBackups(backups),
    backup: () => manualBackup(store, backups),
    async restore(name) {
      const file = store.file;
      // If anything fails after the old file is closed, reopen what is on disk instead of leaving the app without a database.
      try { store = await restore(store, backups, name); } catch (e) { try { store.today(); store.one('SELECT 1'); } catch { store = new Store(file); } throw e; }
    },
    async exportCsv() {
      const r = await dialog.showOpenDialog(win!, { title: 'Choose where to save the spreadsheet files', properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Save here' });
      if (r.canceled || !r.filePaths[0]) return null;
      const dir = join(r.filePaths[0], `${NAME} export ${store.today()}`);
      exportCsv(store, dir);
      return dir;
    },
    showDataFolder: () => { void shell.openPath(dataDir); },
    protection: () => os.diskProtection(),
    sample: dev ? () => loadSample(store) : null,
  });
  ipcMain.handle('call', async (e, name: string, arg: unknown) => {
    if (!win || e.sender !== win.webContents || e.senderFrame !== win.webContents.mainFrame || !Object.hasOwn(api, name)) return { error: 'Not allowed.' };
    used();
    try {
      const value = await (api[name as keyof typeof api] as (a: unknown) => unknown)(arg);
      if (!READS.has(name)) tell('changed');
      return { value };
    } catch (err) {
      if (err instanceof UserError) return { error: err.message, code: err.code };
      console.error(`${name} failed:`, dev ? err : (err as Error).name);
      return { error: 'Something went wrong. Nothing was lost. Try again, and restart the app if it keeps happening.' };
    }
  });
  ipcMain.handle('ready', e => { if (win && e.sender === win.webContents) { const p = pending; pending = null; return p; } return null; });

  // ---- Foxiper's six tools
  const { server, port } = await startHttp({ desk, open: (screen, record) => show(screen, record), changed: () => tell('changed') }, await os.serviceToken(), used);
  writeFileSync(runtime, JSON.stringify({ port, pid: process.pid, version: app.getVersion() }), { mode: 0o600 });

  // ---- backups: now, on waking, and every half hour in case the app stays open past midnight
  const back = () => dailyBackup(store, backups).catch(() => console.error('Daily backup failed'));
  void back();
  powerMonitor.on('resume', () => { void back(); tell('changed'); });
  setInterval(() => {
    void back();
    if (!win && Date.now() - lastUse > IDLE_QUIT) app.quit();
  }, dev && process.env.FRE_TICK ? Number(process.env.FRE_TICK) : 5 * 60_000);

  app.on('will-quit', () => {
    server.close();
    if (existsSync(runtime)) rmSync(runtime, { force: true });
    if (quitting) store.close();
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
    { role: 'editMenu' }, { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }, ...(dev ? [{ role: 'toggleDevTools' as const }] : [])] }, { role: 'windowMenu' },
  ]));
  if (!background) show();
}
