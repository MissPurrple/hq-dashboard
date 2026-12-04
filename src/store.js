// Local files in %APPDATA%\HQ\ : settings, last copy of the dashboards, progress, and the encrypted key.
const fs = require('fs');
const path = require('path');
const { app, safeStorage } = require('electron');

const dir = () => app.getPath('userData');
const file = name => path.join(dir(), name);
function readJSON(name, fallback) { try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch (e) { return fallback; } }
function writeJSON(name, obj) {
  fs.mkdirSync(dir(), { recursive: true });
  const tmp = file(name + '.tmp');
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, file(name));
}
const box = (name, defaults) => ({
  get() { return { ...defaults, ...readJSON(name, {}) }; },
  set(patch) { const v = { ...this.get() }; for (const [k, x] of Object.entries(patch)) if (x !== undefined) v[k] = x; writeJSON(name, v); return v; }
});

const settings = box('settings.json', {
  setupDone: false,
  name: '',             // what HQ calls you
  refreshHours: 4,      // how often dashboards are re-read
  accent: 'violet',     // System colour
  sources: [],          // [{ id, type: 'file'|'folder'|'url', path|url, label }]
  platforms: [],        // [{ key, name, start, goal, goalDate }]
  aiRead: false,        // let Claude read dashboards HQ can't understand (needs a key)
  notifyTime: '', launchAtStartup: false, keepInTray: true, order: [], lastNotified: '', trayHintShown: false
});
const cache = box('cache.json', { readAt: null, dashboards: [] });
// local: tasks you ticked in HQ; completions: what counts for XP; baseline: already done when first read
const progress = box('progress.json', { local: {}, completions: [], baseline: [], seen: [], ai: {} });
const game = box('game.json', { lastLevel: 0, lastReportWeek: '', celebrated: '', pomoDate: '', pomoCount: 0, sound: true, bonus: [], quest: null, questLog: [], questFlash: null });
const metrics = {
  get() { return readJSON('metrics.json', []); },
  add(key, value, date) { const l = metrics.get().filter(e => !(e.key === key && e.date === date)); l.push({ date, key, value }); writeJSON('metrics.json', l); }
};

// The optional Anthropic key is encrypted with your Windows account (DPAPI). Never stored unencrypted.
const memory = {};
const secrets = {
  get(name) {
    if (memory[name]) return memory[name];
    const all = readJSON('secrets.json', {});
    if (all[name]) { try { return safeStorage.decryptString(Buffer.from(all[name], 'base64')); } catch (e) { return ''; } }
    return '';
  },
  set(name, val) {
    const all = readJSON('secrets.json', {});
    if (!val) { delete all[name]; delete memory[name]; }
    else if (!safeStorage.isEncryptionAvailable()) { memory[name] = val; return; }
    else all[name] = safeStorage.encryptString(val).toString('base64');
    writeJSON('secrets.json', all);
  },
  has(name) { return !!secrets.get(name); }
};

module.exports = { settings, cache, progress, game, metrics, secrets };
