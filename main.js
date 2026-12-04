// HQ: the Electron main process (window, tray, reading your dashboards, quests, progress).
const { app, BrowserWindow, session, ipcMain, shell, clipboard, dialog, Tray, Menu, Notification, nativeImage, net, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { settings, cache, progress, game, metrics, secrets } = require('./src/store');
const sources = require('./src/sources');
const { extract, pageText, normStatus, normDate, normPriority } = require('./src/extract');
const { readWithClaude } = require('./src/reader-ai');
const HQ = require('./src/logic');
const GAME = require('./src/game');

const APP_ID = 'app.hq.dashboard';
const INDEX_FILE = path.join(__dirname, 'renderer', 'index.html');
const INDEX_URL = pathToFileURL(INDEX_FILE).href;
const isOurPage = url => typeof url === 'string' && url.split(/[?#]/)[0] === INDEX_URL;
let win = null, tray = null, quitting = false, timer = null, reading = false, offline = false, watchers = [];

function logError(kind, err) {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.appendFileSync(path.join(app.getPath('userData'), 'error.log'), `${new Date().toISOString()} ${kind}: ${(err && err.stack) || err}\n`);
  } catch (e) { /* nothing more to do */ }
}
process.on('uncaughtException', e => logError('uncaughtException', e));
process.on('unhandledRejection', e => logError('unhandledRejection', e));

const fetchImpl = (url, opts) => net.fetch(url, opts);
const today = () => HQ.ymd(new Date());

// ---------- the board: your dashboards with your ticks applied ----------
function board() {
  const c = cache.get(), p = progress.get();
  return { dashboards: (c.dashboards || []).map(d => ({ ...d, tasks: (d.tasks || []).map(t => ({ ...t, done: t.status === 'done' || !!p.local[t.id] })) })) };
}

// ---------- reading ----------
async function readAll() {
  const s = settings.get();
  if (!s.setupDone || reading) return;
  reading = true; push();
  const old = cache.get(), oldById = new Map((old.dashboards || []).map(d => [d.id, d]));
  const p = progress.get();
  const out = [];
  let anyOffline = false;
  try {
    for (const src of s.sources) {
      for (const d of await sources.load(src, fetchImpl)) {
        const prev = oldById.get(d.id);
        if (d.error) { anyOffline = anyOffline || !!d.offline; out.push({ ...(prev || { tasks: [], links: [] }), id: d.id, sourceId: d.sourceId, name: (prev && prev.name) || d.label, where: d.where, kind: d.kind, error: d.error }); continue; }
        const h = sources.hash(d.html);
        if (prev && prev.hash === h && !prev.error) { out.push({ ...prev, sourceId: d.sourceId, where: d.where, kind: d.kind }); continue; }
        const r = extract(d.html, today());
        let tasks = r.tasks, method = r.method, note = r.error || '';
        const key = secrets.get('anthropic');
        if ((method === 'none') && s.aiRead && key) {
          try {
            const raw = p.ai[h] || await readWithClaude(key, r.title || d.label, pageText(d.html), today());
            p.ai = { ...Object.fromEntries(Object.entries(p.ai).slice(-40)), [h]: raw };
            tasks = raw.map(t => ({ title: String(t.title || '').slice(0, 200), status: normStatus(t.status), due: normDate(t.due, today()), priority: normPriority(t.priority), project: '', notes: String(t.notes || '').slice(0, 600), link: '' })).filter(t => t.title);
            method = 'claude';
          } catch (e) { note = 'Claude could not read it: ' + e.message; }
        } else if (method === 'none') note = 'No tasks found. See "How HQ reads dashboards" in Settings.';
        const seenTitle = new Map();
        const withIds = tasks.map(t => {
          const base = t.title.toLowerCase(); const n = (seenTitle.get(base) || 0) + 1; seenTitle.set(base, n);
          return { ...t, id: 't_' + sources.hash(d.id + '|' + base + (n > 1 ? '|' + n : '')) };
        });
        out.push({ id: d.id, sourceId: d.sourceId, name: r.title || d.label, where: d.where, kind: d.kind, hash: h, method, note, links: r.links, tasks: withIds, readAt: Date.now() });
      }
    }
    cache.set({ readAt: Date.now(), dashboards: out });
    offline = anyOffline;
    recordCompletions(p);
  } catch (e) { logError('read', e); }
  finally { reading = false; push(); schedule(); }
}

// Anything newly done counts once for XP. Dashboards seen for the first time give no XP for what was already done.
function recordCompletions(p = progress.get()) {
  const b = board(), seen = new Set(p.seen), got = new Set([...p.completions.map(c => c.id), ...p.baseline]);
  const completions = [...p.completions], baseline = [...p.baseline];
  for (const d of b.dashboards) {
    const first = !seen.has(d.id) && !d.error;
    for (const t of d.tasks) {
      if (!t.done || got.has(t.id)) continue;
      if (first) baseline.push(t.id);
      else completions.push({ id: t.id, title: t.title, dashboard: d.name, date: today(), xp: GAME.xpFor(t) });
      got.add(t.id);
    }
    if (!d.error) seen.add(d.id);
  }
  progress.set({ completions: completions.slice(-5000), baseline: baseline.slice(-5000), seen: [...seen], ai: p.ai });
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(readAll, Math.max(1, Number(settings.get().refreshHours) || 4) * 3600e3);
}

// Re-read straight away when a local dashboard file changes.
function watchLocal() {
  for (const w of watchers) try { w.close(); } catch (e) {}
  watchers = [];
  let t = null;
  for (const s of settings.get().sources) {
    if (s.type === 'url') continue;
    try { watchers.push(fs.watch(s.path, () => { clearTimeout(t); t = setTimeout(readAll, 1500); })); } catch (e) { /* missing: shown as an error */ }
  }
}

// ---------- quests ----------
function logQuest(g, key, result) { return [...(g.questLog || []), { key, at: Date.now(), result }].slice(-200); }
function ensureQuest() {
  const b = board();
  let g = game.get();
  const q = g.quest, now = Date.now();
  let patch = null;
  if (q && GAME.questDone(q, b)) patch = { bonus: [...g.bonus, { date: today(), xp: q.bonus, id: q.key }].slice(-400), questFlash: { key: q.key, title: q.title, xp: q.bonus, at: now }, questLog: logQuest(g, q.key, 'cleared'), quest: null };
  else if (q && now >= q.expiresAt) patch = { questLog: logQuest(g, q.key, 'expired'), quest: null };
  else if (q) return false;
  if (patch) { game.set(patch); g = game.get(); }
  game.set({ quest: GAME.nextQuest(b, today(), now, g.questLog) || null });
  return true;
}

// ---------- state sent to the window (never keys, never raw HTML) ----------
function state() {
  const s = settings.get(), c = cache.get(), p = progress.get();
  return {
    setupDone: s.setupDone, board: board(), readAt: c.readAt, reading, offline,
    completions: p.completions, metrics: metrics.get(), game: game.get(), hasKey: secrets.has('anthropic'),
    settings: { name: s.name, refreshHours: s.refreshHours, accent: s.accent, sources: s.sources, platforms: s.platforms, aiRead: s.aiRead, notifyTime: s.notifyTime, launchAtStartup: s.launchAtStartup, keepInTray: s.keepInTray, order: s.order }
  };
}
function push() {
  try { ensureQuest(); } catch (e) { logError('quest', e); }
  if (win && !win.isDestroyed()) win.webContents.send('state', state());
  updateTray();
}

// ---------- links ----------
function openLink(url) { if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url); }
function openDashboard(id) {
  const d = (cache.get().dashboards || []).find(x => x.id === id);
  if (!d) return;
  if (d.kind === 'url') openLink(d.where);
  else if (settings.get().sources.some(s => s.type !== 'url' && (d.where === s.path || path.dirname(d.where) === s.path))) shell.openPath(d.where);
}

// ---------- tray + daily nudge ----------
function updateTray() {
  if (!tray) return;
  const n = HQ.docket(board(), today()).length;
  tray.setToolTip(`HQ · ${n} on today`);
  tray.setContextMenu(Menu.buildFromTemplate([{ label: `${n} on today`, enabled: false }, { type: 'separator' }, { label: 'Open HQ', click: showWindow }, { label: 'Read dashboards now', click: readAll }, { type: 'separator' }, { label: 'Quit', click: () => { quitting = true; app.quit(); } }]));
}
function checkNudge() {
  const s = settings.get();
  if (!s.notifyTime || !Notification.isSupported()) return;
  const now = new Date(), d = today(), hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (s.lastNotified === d || hhmm < s.notifyTime) return;
  settings.set({ lastNotified: d });
  const n = HQ.docket(board(), d).length;
  const note = new Notification({ title: 'HQ', body: n ? `${n} thing${n > 1 ? 's' : ''} on today` : 'A clear desk today.' });
  note.on('click', showWindow); note.show();
}

// ---------- window ----------
function showWindow() { if (!win || win.isDestroyed()) return createWindow(); if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 900, minWidth: 380, minHeight: 500, title: 'HQ', icon: path.join(__dirname, 'build', 'icon.png'), backgroundColor: '#efe6d3', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, devTools: !app.isPackaged, spellcheck: false }
  });
  win.removeMenu();
  win.loadFile(INDEX_FILE);
  win.webContents.setWindowOpenHandler(({ url }) => { openLink(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!isOurPage(url)) { e.preventDefault(); openLink(url); } });
  win.webContents.on('will-redirect', (e, url) => { if (!isOurPage(url)) e.preventDefault(); });
  win.webContents.on('will-attach-webview', e => e.preventDefault());
  win.on('close', e => {
    const s = settings.get();
    if (!quitting && s.keepInTray && tray) {
      e.preventDefault(); win.hide();
      if (!s.trayHintShown && Notification.isSupported()) { new Notification({ title: 'HQ is still running', body: 'Find it in the tray (bottom right). Right-click it to quit.' }).show(); settings.set({ trayHintShown: true }); }
    }
  });
}

// ---------- requests from the window (only HQ's own page may ask) ----------
function handle(name, fn) {
  ipcMain.handle(name, (e, ...args) => { if (!e.senderFrame || !isOurPage(e.senderFrame.url)) throw new Error('Blocked'); return fn(e, ...args); });
}
const str = (v, max) => typeof v === 'string' && v.length <= max ? v : null;
const newId = () => 's_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function addSources(list) {
  const s = settings.get(), have = new Set(s.sources.map(x => x.path || x.url));
  const add = list.filter(x => !have.has(x.path || x.url)).map(x => ({ id: newId(), ...x }));
  settings.set({ sources: [...s.sources, ...add].slice(0, 100) });
  watchLocal();
}
function cleanPlatforms(list) {
  return (Array.isArray(list) ? list : []).slice(0, 12).map((p, i) => ({
    key: str(p.key, 40) || 'p' + i + Date.now().toString(36), name: (str(p.name, 40) || '').trim(),
    start: Number(p.start) || 0, goal: Number(p.goal) || 0, goalDate: /^\d{4}-\d{2}-\d{2}$/.test(p.goalDate) ? p.goalDate : ''
  })).filter(p => p.name);
}
handle('state:get', () => state());
handle('refresh', () => readAll());
handle('setup:finish', (_e, v) => {
  if (!v || typeof v !== 'object') return;
  settings.set({ setupDone: true, name: (str(v.name, 40) || '').trim(), refreshHours: Math.min(24, Math.max(1, Number(v.refreshHours) || 4)),
    accent: ['violet', 'blue', 'green', 'amber', 'rose'].includes(v.accent) ? v.accent : 'violet', platforms: cleanPlatforms(v.platforms) });
  watchLocal(); readAll();
});
handle('sources:pickFiles', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose dashboard files', properties: ['openFile', 'multiSelections'], filters: [{ name: 'HTML dashboards', extensions: ['html', 'htm'] }] });
  if (!r.canceled) { addSources(r.filePaths.map(p => ({ type: 'file', path: p }))); push(); if (settings.get().setupDone) readAll(); }
});
handle('sources:pickFolder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose a folder of dashboards', properties: ['openDirectory'] });
  if (!r.canceled) { addSources(r.filePaths.map(p => ({ type: 'folder', path: p }))); push(); if (settings.get().setupDone) readAll(); }
});
handle('sources:addUrl', (_e, url, label) => {
  url = (str(url, 2000) || '').trim();
  if (!/^https?:\/\/[^\s]+$/i.test(url)) return { ok: false, error: 'That doesn\'t look like a web link (it should start with https://).' };
  addSources([{ type: 'url', url, label: (str(label, 60) || '').trim() }]); push(); if (settings.get().setupDone) readAll();
  return { ok: true };
});
handle('sources:remove', (_e, id) => {
  const s = settings.get(); settings.set({ sources: s.sources.filter(x => x.id !== id) });
  const c = cache.get(); cache.set({ dashboards: (c.dashboards || []).filter(d => d.sourceId !== id) });
  watchLocal(); push();
});
handle('task:done', (_e, id, done) => {
  if (typeof id !== 'string' || !/^t_[0-9a-f]{16}$/.test(id)) return { ok: false };
  const p = progress.get(), local = { ...p.local };
  if (done) local[id] = new Date().toISOString(); else delete local[id];
  let completions = p.completions;
  if (!done) completions = completions.filter(c => !(c.id === id && c.date === today()));
  progress.set({ local, completions });
  if (done) recordCompletions();
  push();
  return { ok: true };
});
handle('open', (_e, url) => openLink(url));
handle('openDashboard', (_e, id) => openDashboard(id));
handle('summon', (_e, prompt) => { if (typeof prompt === 'string' && prompt.length <= 8000) { clipboard.writeText(prompt); shell.openExternal('https://claude.ai/new?q=' + encodeURIComponent(prompt)); } });
handle('copy', (_e, text) => { if (typeof text === 'string' && text.length <= 20000) clipboard.writeText(text); });
handle('order:save', (_e, ids) => { if (Array.isArray(ids)) settings.set({ order: ids.filter(x => typeof x === 'string' && x.length < 40).slice(0, 200) }); push(); });
handle('metrics:set', (_e, key, value) => {
  const n = Math.round(Number(value));
  if (!settings.get().platforms.some(p => p.key === key) || !Number.isFinite(n) || n < 0) return;
  metrics.add(key, n, today()); push();
});
handle('settings:save', (_e, v) => {
  if (!v || typeof v !== 'object') return;
  const patch = {};
  if ('name' in v) patch.name = (str(v.name, 40) || '').trim();
  if ('refreshHours' in v) patch.refreshHours = Math.min(24, Math.max(1, Number(v.refreshHours) || 4));
  if ('accent' in v && ['violet', 'blue', 'green', 'amber', 'rose'].includes(v.accent)) patch.accent = v.accent;
  if ('platforms' in v) patch.platforms = cleanPlatforms(v.platforms);
  if ('aiRead' in v) patch.aiRead = !!v.aiRead;
  if ('notifyTime' in v) patch.notifyTime = /^\d\d:\d\d$/.test(v.notifyTime) ? v.notifyTime : '';
  if ('launchAtStartup' in v) patch.launchAtStartup = !!v.launchAtStartup;
  if ('keepInTray' in v) patch.keepInTray = !!v.keepInTray;
  const s = settings.set(patch);
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: s.launchAtStartup });
  schedule(); push();
});
handle('key:set', (_e, key) => { secrets.set('anthropic', (str(key, 300) || '').trim()); push(); });
const DAY = /^\d{4}-\d{2}-\d{2}$/;
handle('game:set', (_e, v) => {
  if (!v || typeof v !== 'object') return;
  game.set({ lastLevel: Number(v.lastLevel) || undefined, lastReportWeek: DAY.test(v.lastReportWeek) ? v.lastReportWeek : undefined, celebrated: DAY.test(v.celebrated) ? v.celebrated : undefined,
    pomoDate: DAY.test(v.pomoDate) ? v.pomoDate : undefined, pomoCount: Number.isInteger(v.pomoCount) && v.pomoCount >= 0 && v.pomoCount < 100 ? v.pomoCount : undefined, sound: typeof v.sound === 'boolean' ? v.sound : undefined });
  push();
});
handle('quest:reject', (_e, key) => {
  const g = game.get(), q = g.quest;
  if (!q || key !== q.key) return { ok: false };
  game.set({ questLog: logQuest(g, q.key, 'rejected'), quest: null }); ensureQuest(); push();
  return { ok: true };
});
handle('notify', (_e, title, body) => {
  if (typeof title !== 'string' || typeof body !== 'string' || title.length > 80 || body.length > 200 || !Notification.isSupported()) return;
  const n = new Notification({ title, body }); n.on('click', showWindow); n.show();
  if (win && !win.isDestroyed() && !win.isFocused()) win.flashFrame(true);
});
handle('reset:all', async () => { // "Start over" in Settings
  const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Cancel', 'Start over'], defaultId: 0, cancelId: 0, message: 'Start over?', detail: 'This clears your name, dashboards, XP and settings on this PC. Your dashboard files are not touched.' });
  if (r.response !== 1) return;
  for (const f of ['settings.json', 'cache.json', 'progress.json', 'game.json', 'metrics.json', 'secrets.json']) fs.rmSync(path.join(app.getPath('userData'), f), { force: true });
  watchLocal(); push();
});

// ---------- Start menu entry (keeps notifications working) ----------
function ensureStartMenuShortcut() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  try {
    const lnk = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'HQ.lnk');
    let cur = null; try { cur = shell.readShortcutLink(lnk); } catch (e) {}
    if (cur && cur.target === process.execPath && cur.appUserModelId === APP_ID) return;
    shell.writeShortcutLink(lnk, cur ? 'replace' : 'create', { target: process.execPath, cwd: path.dirname(process.execPath), appUserModelId: APP_ID, description: 'HQ' });
  } catch (e) { logError('shortcut', e); }
}

app.on('web-contents-created', (_e, wc) => { wc.setWindowOpenHandler(({ url }) => { openLink(url); return { action: 'deny' }; }); });

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', showWindow);
  app.whenReady().then(() => {
    if (!app.isPackaged && process.env.HQ_TEST_LINUX_KEYCHAIN && process.platform === 'linux') require('electron').safeStorage.setUsePlainTextEncryption(true); // tests only
    app.setAppUserModelId(APP_ID);
    session.defaultSession.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    ensureStartMenuShortcut();
    createWindow();
    const img = nativeImage.createFromPath(path.join(__dirname, 'build', 'tray.png'));
    tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img);
    tray.on('click', showWindow);
    updateTray();
    watchLocal();
    readAll();
    setInterval(checkNudge, 30e3);
    setInterval(() => { try { if (ensureQuest()) push(); } catch (e) { logError('quest', e); } }, 60e3);
    powerMonitor.on('resume', () => { const c = cache.get(); if (!c.readAt || Date.now() - c.readAt > (Number(settings.get().refreshHours) || 4) * 3600e3) readAll(); });
  });
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => { if (!tray || !settings.get().keepInTray) app.quit(); });
}
