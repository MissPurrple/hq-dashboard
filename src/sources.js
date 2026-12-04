// Loads your dashboards: single HTML files, every HTML file in a folder, or web links.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const hash = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);
const MAX_BYTES = 8 * 1024 * 1024; // skip anything bigger than 8 MB

function readFileDash(p) {
  const st = fs.statSync(p);
  if (st.size > MAX_BYTES) throw new Error('File is over 8 MB.');
  return { html: fs.readFileSync(p, 'utf8'), mtime: st.mtimeMs };
}

// One source can give several dashboards (a folder). Each: { id, sourceId, label, where, html } or { …, error }
async function load(source, fetchImpl) {
  if (source.type === 'file') {
    const id = 'f_' + hash(source.path);
    try { return [{ id, sourceId: source.id, where: source.path, kind: 'file', label: path.basename(source.path).replace(/\.html?$/i, ''), ...readFileDash(source.path) }]; }
    catch (e) { return [{ id, sourceId: source.id, where: source.path, kind: 'file', label: path.basename(source.path), error: e.code === 'ENOENT' ? 'File not found. Was it moved or renamed?' : e.message }]; }
  }
  if (source.type === 'folder') {
    let names;
    try { names = fs.readdirSync(source.path).filter(n => /\.html?$/i.test(n)).sort(); }
    catch (e) { return [{ id: 'd_' + hash(source.path), sourceId: source.id, where: source.path, kind: 'folder', label: path.basename(source.path), error: 'Folder not found.' }]; }
    return names.slice(0, 50).map(n => {
      const p = path.join(source.path, n), id = 'f_' + hash(p);
      try { return { id, sourceId: source.id, where: p, kind: 'file', label: n.replace(/\.html?$/i, ''), ...readFileDash(p) }; }
      catch (e) { return { id, sourceId: source.id, where: p, kind: 'file', label: n, error: e.message }; }
    });
  }
  if (source.type === 'url') {
    const id = 'u_' + hash(source.url);
    const base = { id, sourceId: source.id, where: source.url, kind: 'url', label: source.label || new URL(source.url).hostname };
    try {
      const res = await fetchImpl(source.url, { signal: AbortSignal.timeout(30000), headers: { Accept: 'text/html,*/*' } });
      if (!res.ok) return [{ ...base, error: `The page answered ${res.status}.` }];
      const html = await res.text();
      if (html.length > MAX_BYTES) return [{ ...base, error: 'Page is over 8 MB.' }];
      return [{ ...base, html }];
    } catch (e) { return [{ ...base, error: 'Could not reach this link (offline, or the site refused).', offline: true }]; }
  }
  return [];
}

module.exports = { load, hash };
