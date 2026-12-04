// The desk. Data comes from the main process (window.hq); logic from window.HQ and window.GAME.
(() => {
const H = window.HQ, G = window.GAME, api = window.hq;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = n => Number(n).toLocaleString();
const ACCENTS = ['violet', 'blue', 'green', 'amber', 'rose'];
let S = null, lastDay = null;
const today = () => H.ymd(new Date());
const name = () => (S && S.settings.name) || '';

// ---------- toast ----------
let toastTimer = null;
function toast(msg, undo) {
  const t = $('toast');
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button" id="undoBtn">Undo</button>' : ''}`;
  t.hidden = false; clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, undo ? 7000 : 4500);
  if (undo) $('undoBtn').onclick = async () => { t.hidden = true; await undo(); };
}
async function setDone(id, done) {
  const r = await api.setDone(id, done);
  if (!r || !r.ok) return toast('Could not save that.');
  toast(done ? 'Done. +XP' : 'Back on your list.', done ? () => api.setDone(id, false) : null);
}

// ---------- accent ----------
function applyAccent(a) { document.documentElement.dataset.accent = ACCENTS.includes(a) ? a : 'violet'; }
const swatches = (el, current, onPick) => {
  el.innerHTML = ACCENTS.map(a => `<button type="button" class="sw ${a === current ? 'on' : ''}" data-a="${a}" aria-label="${a}" title="${a}"><i data-accent-swatch="${a}"></i></button>`).join('');
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => onPick(b.dataset.a));
};

// ---------- dashboards list (setup + settings share it) ----------
function sourcesHtml(list) {
  if (!list.length) return '<li class="small">No dashboards yet.</li>';
  return list.map(s => `<li><span class="chip">${s.type === 'url' ? 'Link' : s.type === 'folder' ? 'Folder' : 'File'}</span><span class="src">${esc(s.label || s.path || s.url)}</span><button type="button" class="rm" data-rm="${esc(s.id)}" aria-label="Remove">✕</button></li>`).join('');
}
function wireSources(root) {
  root.querySelectorAll('.pickFiles').forEach(b => b.onclick = () => api.pickFiles());
  root.querySelectorAll('.pickFolder').forEach(b => b.onclick = () => api.pickFolder());
  root.querySelectorAll('.urlForm').forEach(f => f.onsubmit = async e => {
    e.preventDefault();
    const inp = f.querySelector('.urlIn'), r = await api.addUrl(inp.value);
    if (r && r.ok) inp.value = ''; else toast((r && r.error) || 'Could not add that link.');
  });
  root.addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (b) api.removeSource(b.dataset.rm); });
}

// ---------- accounts editor (setup + settings) ----------
function platRow(p = {}) {
  return `<div class="prow" data-key="${esc(p.key || '')}"><input class="pn" type="text" maxlength="40" placeholder="Name (e.g. Newsletter)" value="${esc(p.name || '')}">
    <input class="ps" type="number" min="0" placeholder="Now" value="${p.start ?? ''}"><input class="pg" type="number" min="0" placeholder="Goal" value="${p.goal || ''}">
    <input class="pd" type="date" value="${esc(p.goalDate || '')}" title="Goal date"><button type="button" class="rm" aria-label="Remove">✕</button></div>`;
}
function readPlats(root) {
  return [...root.querySelectorAll('.prow')].map(r => ({ key: r.dataset.key || undefined, name: r.querySelector('.pn').value, start: r.querySelector('.ps').value, goal: r.querySelector('.pg').value, goalDate: r.querySelector('.pd').value }));
}
function wirePlats(list, addBtn) {
  addBtn.onclick = () => { list.insertAdjacentHTML('beforeend', platRow()); };
  list.addEventListener('click', e => { if (e.target.matches('.rm')) e.target.closest('.prow').remove(); });
}

// ---------- first run ----------
let setupAccent = 'violet';
function renderSetup() {
  swatches($('sAccent'), setupAccent, a => { setupAccent = a; applyAccent(a); renderSetup(); });
  $('sSources').innerHTML = sourcesHtml(S.settings.sources);
}
wireSources($('setup'));
wirePlats($('sPlatforms'), $('sAddPlat'));
$('sStart').onclick = async () => {
  if (!$('sName').value.trim()) { $('sMsg').textContent = 'Tell HQ what to call you first.'; $('sName').focus(); return; }
  if (!S.settings.sources.length) { $('sMsg').textContent = 'Add at least one dashboard.'; return; }
  await api.finishSetup({ name: $('sName').value, refreshHours: $('sHours').value, accent: setupAccent, platforms: readPlats($('sPlatforms')) });
};

// ---------- header ----------
function ago(ts) { const m = Math.round((Date.now() - ts) / 6e4); return m < 2 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; }
function renderHeader() {
  const now = new Date();
  $('date').textContent = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const [a, b, c] = H.greeting(now.getHours(), name());
  $('greet').innerHTML = `${esc(a)}<em>${esc(b)}</em>${esc(c)}`;
  $('fresh').textContent = S.reading ? 'Reading your dashboards…' : S.readAt ? 'Updated ' + ago(S.readAt) : '';
  $('refresh').disabled = !!S.reading;
}
function renderBanner() {
  const errs = H.dashboards(S.board).filter(d => d.error);
  $('banner').textContent = S.offline ? 'Some web dashboards could not be reached. Showing their last copy.'
    : errs.length ? `${errs.length} dashboard${errs.length > 1 ? 's' : ''} couldn't be read: ${errs.map(d => d.name).join(', ')}. Check them in Settings.` : '';
}

// ---------- the System ----------
let prevXp = null, prevTodayXp = null;
function renderSystem() {
  const d = today(), st = G.status(S.board, S.completions, d, S.game.bonus), q = st.today, goal = G.DAILY_XP_GOAL;
  const pomos = S.game.pomoDate === d ? S.game.pomoCount : 0;
  const tile = (label, value, sub, pct) => `<div class="acct sys"><div class="pl"><span>${label}</span></div><div class="num">${value}</div>${sub ? `<div class="goal">${sub}</div>` : ''}${pct == null ? '' : `<div class="bar"><i style="width:${pct}%"></i></div>`}</div>`;
  $('sysStatus').innerHTML =
    `<div class="acct sys"><div class="pl"><span>Hunter · ${esc(name() || 'you')}</span></div><div class="num"><span class="rank">${st.rank}</span>Lv ${st.level}</div><div class="goal">XP ${num(st.into)} / ${num(st.need)}</div><div class="bar"><i style="width:${st.pct}%"></i></div></div>` +
    tile('Daily quest', q.complete ? 'Complete' : `${q.cleared} / ${q.target}`, q.complete ? 'anything more is a bonus' : `clear ${q.target}, not all ${q.cleared + q.open}`, q.target ? Math.min(100, Math.round(q.cleared / q.target * 100)) : 0) +
    tile('XP today', `+${q.xp}`, q.xp >= goal ? 'goal cleared' : `goal +${goal}`, Math.min(100, Math.round(q.xp / goal * 100))) +
    tile('Streak', `${st.streak} day${st.streak === 1 ? '' : 's'}`, 'days with something done', null) +
    tile('Focus', `${pomos}`, `pomodoro${pomos === 1 ? '' : 's'} today`, null) +
    `<button type="button" class="acct sys report" id="reportBtn"><div class="pl"><span>Weekly</span></div><div class="num">Report</div><div class="goal">open</div></button>`;
  $('reportBtn').onclick = () => openReport(d);
  renderQuest();
  const behind = H.behind(S.board, d);
  $('penalty').innerHTML = behind.length ? `⚠ <b>Penalty zone:</b> ${behind.map(b => `${esc(b.dashboard.name)} is ${b.late} items behind`).join(' · ')}. Catch-up block first: 90 minutes before any new work.` : '';
  if (prevXp != null && st.xp !== prevXp) xpPop(prevXp, st.xp);
  if (prevTodayXp != null && prevTodayXp < goal && q.xp >= goal && S.game.celebrated !== d) { api.setGame({ celebrated: d }); setTimeout(() => celebrate(q.xp), 1600); }
  prevXp = st.xp; prevTodayXp = q.xp;
  const last = S.game.lastLevel || 0;
  if (!last) api.setGame({ lastLevel: st.level });
  else if (st.level > last) { api.setGame({ lastLevel: st.level }); setTimeout(() => { sound('level'); sysShow(`<div class="stitle">[ SYSTEM ]</div><h2 id="sTitle" class="lvlup">LEVEL UP</h2><p style="text-align:center">You are now <b>Level ${st.level}</b> · Rank ${st.rank}</p><div class="row"><button type="button" id="sysOk">Accept</button></div>`); }, 1500); }
  const fl = S.game.questFlash;
  let seen = 0; try { seen = Number(localStorage.getItem('hq-flash-seen')) || 0; } catch (e) {}
  if (fl && fl.at > seen) { try { localStorage.setItem('hq-flash-seen', String(fl.at)); } catch (e) {} if (Date.now() - fl.at < 10 * 60e3) setTimeout(() => questCleared(fl), 900); }
}
const left = ms => { const m = Math.max(0, Math.round(ms / 60e3)); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; };
function renderQuest() {
  const q = S.game.quest;
  if (!q) { $('squest').innerHTML = '<div class="slabel">Quest</div><div class="qrow"><div class="qmeta">No quest right now: nothing urgent on your dashboards.</div></div>'; return; }
  $('squest').innerHTML = `<div class="slabel">Quest <span>· ${esc(left(q.expiresAt - Date.now()))} left</span></div>
    <div class="qrow"><div><div class="qtitle">${esc(q.title)}</div><div class="qmeta">${esc(q.dashboard)}${q.big ? ' · big one' : ''} · Reward task XP + ${q.bonus} quest bonus</div></div>
    <div class="row" style="margin:0"><button type="button" id="qOpen">Open</button><button type="button" id="qReject" title="Swap for a different quest">Reject</button></div></div>`;
  $('qOpen').onclick = () => openItem(q.id, null);
  $('qReject').onclick = async () => { const r = await api.rejectQuest(q.key); toast(r && r.ok ? 'Quest rejected. New one in.' : 'Could not swap the quest.'); };
}

// ---------- accounts ----------
let editing = null;
function renderAccounts() {
  const list = G.accounts(S.settings.platforms, S.metrics, today());
  $('statsLabel').hidden = !list.length;
  $('accounts').innerHTML = list.map(a => {
    const wk = a.week == null ? '<span class="goal">no update yet</span>' : `<span class="wk ${a.week >= 0 ? 'up' : 'down'}">${a.week >= 0 ? '+' : ''}${num(a.week)} this week</span>`;
    const inner = editing === a.key ? `<input type="number" min="0" id="acctIn" value="${a.value}" aria-label="${esc(a.name)}"><span class="goal">Enter to save · Esc to cancel</span>`
      : `<div class="num">${num(a.value)}</div>${wk}${a.goal ? `<div class="bar"><i style="width:${a.pct}%"></i></div><div class="goal">Goal ${num(a.goal)}${a.perWeek != null ? ` · needs +${num(a.perWeek)}/wk` : ''}</div>` : ''}`;
    return `<div class="acct" role="button" tabindex="0" data-key="${esc(a.key)}" title="Click to update"><div class="pl"><span>${esc(a.name)}</span>${a.stale ? '<span class="dot" title="Not updated for a week"></span>' : ''}</div>${inner}</div>`;
  }).join('');
  const inp = $('acctIn');
  if (inp) {
    inp.focus(); inp.select();
    inp.onkeydown = async e => { if (e.key === 'Escape') { editing = null; renderAccounts(); } if (e.key === 'Enter') { const k = editing; editing = null; await api.setMetric(k, inp.value); toast('Number saved'); } };
    inp.onblur = () => setTimeout(() => { if (editing) { editing = null; renderAccounts(); } }, 150);
  }
}
$('accounts').addEventListener('click', e => { const t = e.target.closest('.acct'); if (!t || editing === t.dataset.key) return; editing = t.dataset.key; renderAccounts(); });
$('accounts').addEventListener('keydown', e => { const t = e.target.closest('.acct'); if (t && e.key === 'Enter' && !editing) { editing = t.dataset.key; renderAccounts(); } });

// ---------- docket ----------
function li(t) {
  const lateTxt = t.late > 0 ? (t.late === 1 ? '1 day late' : t.late + ' days late') : '';
  return `<li><button class="box" type="button" data-act="done" data-id="${esc(t.id)}" aria-label="Mark ${esc(t.title)} done"></button><button class="tlink" type="button" data-act="open" data-id="${esc(t.id)}">${esc(t.title)}</button><span>${lateTxt ? `<span class="late">${esc(lateTxt)}</span> ` : ''}<span class="tag">${esc(t.tag || t.dashboard)}</span></span></li>`;
}
function renderDocket() {
  const d = today(), dk = H.docket(S.board, d), first = H.doFirst(S.board, d), SHOW = 6;
  const ranked = dk.slice().sort((a, b) => H.urgency(b) - H.urgency(a)), top = ranked.slice(0, SHOW), rest = ranked.slice(SHOW);
  $('dofirst').innerHTML = first && dk.length > 1 ? `<b>DO THIS FIRST</b><button type="button" data-act="open" data-id="${esc(first.id)}">${esc(first.title)}</button> · ${esc(first.why)}` : '';
  $('docket').innerHTML = dk.length ? top.map(li).join('') : `<li><span></span><span class="empty">${S.readAt ? 'Nothing due today. Pick one from below and get ahead.' : 'Reading your dashboards…'}</span></li>`;
  $('moreWrap').hidden = !rest.length;
  if (rest.length) { $('moreSum').textContent = `${rest.length} more due`; $('docketMore').innerHTML = rest.map(li).join(''); }
  const lateN = dk.filter(i => i.late > 0).length;
  $('headline').textContent = dk.length > SHOW ? `${dk.length} due${lateN ? `, ${lateN} carried over` : ''}. These ${SHOW} first.` : H.headline(dk);
  const fu = H.further(S.board, d).map(t => ({ ...t, tag: H.fmt(t.due) }));
  $('further').innerHTML = fu.length ? fu.map(li).join('') : '<li><span></span><span class="empty">Nothing in the next three days.</span></li>';
  const dg = H.doing(S.board).slice(0, 6);
  $('doing').innerHTML = dg.length ? dg.map(li).join('') : '<li><span></span><span class="empty">Nothing marked in progress.</span></li>';
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  if (b.dataset.act === 'done') { b.disabled = true; await setDone(b.dataset.id, true); b.disabled = false; }
  else if (b.dataset.act === 'open') openItem(b.dataset.id, null);
});

// ---------- connections ----------
function renderLinks() {
  const seen = new Set(), all = [];
  for (const d of H.dashboards(S.board)) for (const l of d.links || []) if (!seen.has(l.url) && all.length < 16) { seen.add(l.url); all.push({ ...l, from: d.name }); }
  $('connWrap').hidden = !all.length;
  $('links').innerHTML = all.map(l => `<a class="btn" href="${esc(l.url)}" target="_blank" title="${esc(l.from)}">${esc(l.label)}</a>`).join('');
}

// ---------- dashboards board ----------
const ordered = () => { const o = S.settings.order || [], ds = H.dashboards(S.board); const pos = id => { const i = o.indexOf(id); return i < 0 ? 1e9 : i; }; return ds.map((d, i) => ({ d, i })).sort((a, b) => pos(a.d.id) - pos(b.d.id) || a.i - b.i).map(x => x.d); };
const METHOD = { 'hq-block': 'HQ block', marked: 'marked', auto: 'auto', claude: 'read by Claude', none: 'no tasks found', error: 'HQ block error' };
function renderBoard() {
  const d = today(), ds = ordered();
  $('board').innerHTML = ds.length ? ds.map(x => {
    const s = H.stats(x, d);
    return `<div class="card" role="button" tabindex="0" draggable="true" data-id="${esc(x.id)}" aria-label="${esc(x.name)}"><span class="tag">${esc(x.error ? 'not read' : METHOD[x.method] || '')}</span><h3>${esc(x.name)}</h3><div class="bar"><i style="width:${s.pct}%"></i></div>
      <div class="meta"><span>${s.open} open</span>${s.doing ? `<span>${s.doing} doing</span>` : ''}${s.waiting ? `<span>${s.waiting} waiting</span>` : ''}${s.late ? `<span class="warn">${s.late} late</span>` : ''}</div>
      ${x.error ? `<div class="closeit">${esc(x.error)}</div>` : x.note ? `<div class="closeit">${esc(x.note)}</div>` : s.next ? `<div class="next">Next: ${esc(s.next.title)}${s.next.due ? ` · ${esc(H.fmt(s.next.due))}` : ''}</div>` : ''}</div>`;
  }).join('') : '<p class="empty">Add dashboards in Settings.</p>';
}
let dragId = null;
const board = $('board');
board.addEventListener('dragstart', e => { const c = e.target.closest('.card'); if (!c) return; dragId = c.dataset.id; c.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); });
board.addEventListener('dragend', () => { dragId = null; board.querySelectorAll('.dragging,.over').forEach(x => x.classList.remove('dragging', 'over')); });
board.addEventListener('dragover', e => { const c = e.target.closest('.card'); if (!c || !dragId) return; e.preventDefault(); board.querySelectorAll('.over').forEach(x => x !== c && x.classList.remove('over')); c.classList.add('over'); });
board.addEventListener('drop', e => { const c = e.target.closest('.card'); if (!c || !dragId) return; e.preventDefault(); const ids = ordered().map(x => x.id).filter(id => id !== dragId); ids.splice(ids.indexOf(c.dataset.id), 0, dragId); S.settings.order = ids; renderBoard(); api.saveOrder(ids); });
board.addEventListener('click', e => { const c = e.target.closest('.card'); if (c) openDash(c.dataset.id); });
board.addEventListener('keydown', e => { const c = e.target.closest('.card'); if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openDash(c.dataset.id); } });

// ---------- overlay ----------
let lastFocus = null, view = null;
function showOverlay(html, wide = true) {
  if (!$('ov').classList.contains('open')) lastFocus = document.activeElement;
  $('panel').className = 'sheet tape panel' + (wide ? ' wide' : '');
  $('panel').innerHTML = html; $('ov').classList.add('open');
  $('close').onclick = closePanel; $('close').focus();
}
function closePanel() { $('ov').classList.remove('open'); view = null; if (lastFocus && lastFocus.focus) lastFocus.focus(); }
$('ov').addEventListener('click', e => { if (e.target.id === 'ov') closePanel(); });
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if ($('sysov').classList.contains('open')) return sysClose();
  if (!$('ov').classList.contains('open')) return;
  if (view && view.type === 'item' && view.dashId) openDash(view.dashId); else closePanel();
});
function wireClaude(prompt) {
  $('copyP').onclick = async () => { await api.copy(prompt); toast('Prompt copied. Paste it into Claude and add what you need.'); };
  $('summon').onclick = () => api.summon(prompt);
}
const stCls = st => 'st-' + ({ todo: 'to-make', doing: 'in-progress', waiting: 'waiting', done: 'done', dropped: 'skipped' }[st] || 'to-make');
const stLabel = st => ({ todo: 'To do', doing: 'In progress', waiting: 'Waiting', done: 'Done', dropped: 'Dropped' }[st] || st);

function openDash(id) {
  const dash = H.dashboards(S.board).find(x => x.id === id); if (!dash) return closePanel();
  view = { type: 'dash', dashId: id };
  const d = today(), its = H.items(dash, d), s = H.stats(dash, d), cutoff = H.plusDays(d, 14);
  const row = t => `<li><button type="button" class="item ${t.late > 0 ? 'late' : ''}" data-id="${esc(t.id)}"><span class="chip">${esc(t.priority || '·')}</span><span><span class="t">${esc(t.title)}</span><br><span class="pill ${stCls(t.status)}">${esc(stLabel(t.status))}</span></span><span class="r">${t.due ? (t.late > 0 ? `<span class="late">${t.late}d late</span>` : esc(H.fmt(t.due))) : ''}</span></button></li>`;
  const soon = its.filter(t => !t.due || t.due <= cutoff || t.late > 0), later = its.filter(t => !soon.includes(t));
  showOverlay(`<button class="x" type="button" id="close">Close</button>
    <div class="hand">${s.open} open · ${s.done} done${s.late ? ` · ${s.late} late` : ''}</div><h2 id="pTitle">${esc(dash.name)}</h2><div class="bar"><i style="width:${s.pct}%"></i></div>
    ${dash.error ? `<div class="alert red">${esc(dash.error)}</div>` : dash.note ? `<div class="alert amber">${esc(dash.note)}</div>` : ''}
    ${s.late >= 3 ? `<div class="alert red">You're behind here: ${s.late} items late. Clear the late ones before anything new.</div>` : ''}
    ${its.length ? `<ul class="items">${soon.map(row).join('')}</ul>${later.length ? `<details class="later"><summary>Later · ${later.length} more</summary><ul class="items">${later.map(row).join('')}</ul></details>` : ''}` : '<p class="empty">Nothing open here.</p>'}
    <div class="row"><button class="btn solid" type="button" id="openD">Open dashboard</button><button class="btn" type="button" id="copyP">Copy Claude prompt</button><button class="btn" type="button" id="summon">Open in Claude</button></div>`);
  $('openD').onclick = () => api.openDashboard(id);
  wireClaude(H.dashboardPrompt(dash, d));
  $('panel').querySelectorAll('.item').forEach(b => b.onclick = () => openItem(b.dataset.id, id));
}
function openItem(id, dashId) {
  const t = H.findTask(S.board, id); if (!t) return dashId ? openDash(dashId) : closePanel();
  view = { type: 'item', dashId, id };
  const d = today(), adv = H.advice(t, d);
  showOverlay(`<button class="x" type="button" id="close">Close</button>${dashId ? '<button class="back" type="button" id="back">← Back</button>' : ''}
    <div class="hand">${esc(t.dashboard)}</div><h2 id="pTitle">${esc(t.title)}</h2>
    <div class="facts"><span>Status <b>${esc(stLabel(t.status))}</b></span>${t.due ? `<span>Due <b>${esc(H.fmt(t.due))}</b></span>` : ''}${t.priority ? `<span>Priority <b>${esc(t.priority)}</b></span>` : ''}</div>
    ${adv ? `<div class="alert ${adv.level}">${esc(adv.text)}</div>` : ''}
    ${t.notes ? `<p class="note">${esc(t.notes)}</p>` : ''}
    <div class="row"><button class="btn solid" type="button" id="doneB">${t.done ? 'Mark not done' : 'Mark done'}</button><button class="btn" type="button" id="openD">Open dashboard</button>${t.link ? '<button class="btn" type="button" id="openL">Open link</button>' : ''}<button class="btn" type="button" id="copyP">Copy Claude prompt</button><button class="btn" type="button" id="summon">Open in Claude</button></div>
    <p class="small">Marking done here is saved in HQ. To change the dashboard itself, edit it where it lives.</p>`);
  if (dashId) $('back').onclick = () => openDash(dashId);
  $('doneB').onclick = async () => { await setDone(id, !t.done); dashId ? openDash(dashId) : closePanel(); };
  $('openD').onclick = () => api.openDashboard(t.dashboardId);
  if (t.link) $('openL').onclick = () => api.open(t.link);
  wireClaude(H.itemPrompt(t));
}

// ---------- System pop-ups ----------
function sysShow(html) { $('syspanel').innerHTML = html; $('sysov').classList.add('open'); const ok = $('sysOk'); if (ok) { ok.onclick = sysClose; ok.focus(); } }
function sysClose() { $('sysov').classList.remove('open'); }
$('sysov').addEventListener('click', e => { if (e.target.id === 'sysov') sysClose(); });
function celebrate(xp) {
  sound('goal');
  sysShow(`<div class="stitle">[ SYSTEM ]</div><h2 id="sTitle" class="lvlup">DAILY QUEST CLEARED</h2><p style="text-align:center">+${xp} XP today, above your daily goal of ${G.DAILY_XP_GOAL}.</p><p style="text-align:center"><b>Reward: a real break.</b> Step away from the screen.</p><div class="row"><button type="button" id="breakBtn">Start a break</button><button type="button" id="sysOk">Accept</button></div>`);
  $('breakBtn').onclick = () => { sysClose(); pomo.set('break'); pomo.start(); };
}
function questCleared(fl) {
  sound('goal');
  sysShow(`<div class="stitle">[ SYSTEM ]</div><h2 id="sTitle" class="lvlup">QUEST CLEARED</h2><p style="text-align:center"><b>${esc(fl.title)}</b></p><p style="text-align:center">Quest bonus <b>+${fl.xp} XP</b>. The System noticed.</p><div class="row"><button type="button" id="sysOk">Accept</button></div>`);
}
function maybeAutoReport() {
  const now = new Date(), dow = now.getDay();
  const ref = dow === 0 && now.getHours() >= 17 ? today() : dow === 1 ? H.plusDays(today(), -1) : null;
  if (ref && S.game.lastReportWeek !== G.monday(ref) && S.completions.length && !$('sysov').classList.contains('open')) openReport(ref);
}
function openReport(ref) {
  const r = G.weekly(S.board, S.completions, S.game.bonus, S.settings.platforms, S.metrics, ref);
  const rows = r.accounts.map(a => `<tr><td>${esc(a.name)}</td><td>${num(a.value)}</td><td class="${a.gain > 0 ? 'up' : a.gain < 0 ? 'down' : ''}">${a.gain == null ? '–' : (a.gain >= 0 ? '+' : '') + num(a.gain)}</td></tr>`).join('');
  sysShow(`<div class="stitle">[ SYSTEM ]</div><h2 id="sTitle">WEEKLY REPORT</h2>
    <p style="text-align:center">${esc(H.fmt(r.from))} – ${esc(H.fmt(r.to))} · <b>+${num(r.xp)} XP</b> · ${r.cleared} done</p>
    <div class="lbl">What went well</div><ul>${r.wins.length ? r.wins.map(w => `<li>${esc(w)}</li>`).join('') : '<li>A quiet week. One strong day turns it around.</li>'}</ul>
    ${rows ? `<table>${rows}</table>` : ''}
    <div class="lbl" style="margin-top:14px">Next week's focus</div><p>${esc(r.focus)}</p>
    <div class="row"><button type="button" id="sysOk">Accept</button></div>`);
  api.setGame({ lastReportWeek: G.monday(ref) });
}

// ---------- sound + XP pop ----------
let actx = null;
function sound(kind) {
  if (S && S.game.sound === false) return;
  try {
    actx = actx || new AudioContext();
    const t0 = actx.currentTime;
    const note = (f, at, len, vol = 0.08, type = 'sine') => { const o = actx.createOscillator(), g = actx.createGain(); o.type = type; o.frequency.setValueAtTime(f, t0 + at); g.gain.setValueAtTime(0, t0 + at); g.gain.linearRampToValueAtTime(vol, t0 + at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len); o.connect(g).connect(actx.destination); o.start(t0 + at); o.stop(t0 + at + len + 0.05); };
    if (kind === 'xp') { for (let i = 0; i < 6; i++) note(520 + i * 70, i * 0.12, 0.09, 0.035, 'triangle'); note(1180, 0.78, 0.5, 0.06); }
    else if (kind === 'timer') [880, 660, 880].forEach((f, i) => note(f, i * 0.22, 0.3, 0.07));
    else { [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.13, 0.45, 0.07)); note(1319, 0.6, 0.9, 0.05); }
  } catch (e) { /* no audio device */ }
}
let popTimer = null, popRaf = null;
function xpPop(from, to) {
  const el = $('xppop'); clearTimeout(popTimer); cancelAnimationFrame(popRaf);
  el.hidden = false; el.classList.remove('out');
  const gain = to - from;
  $('xpGain').textContent = (gain > 0 ? '+' : '') + gain + ' XP'; $('xpGain').className = gain > 0 ? 'up' : 'down';
  if (gain > 0) sound('xp');
  const start = performance.now();
  const step = now => {
    const k = Math.min(1, (now - start) / 1200), L = G.level(Math.round(from + (to - from) * k));
    $('xpLv').textContent = `${L.rank} · Lv ${L.level}`; $('xpNum').textContent = `${num(L.into)} / ${num(L.need)}`; $('xpBar').style.width = L.pct + '%';
    if (k < 1) popRaf = requestAnimationFrame(step);
    else popTimer = setTimeout(() => { el.classList.add('out'); popTimer = setTimeout(() => { el.hidden = true; }, 400); }, 1800);
  };
  popRaf = requestAnimationFrame(step);
}

// ---------- Pomodoro ----------
const pomo = (() => {
  const ls = { get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  const prefs = ls.get('hq-pomo-prefs', { focus: 50, break: 10, auto: true });
  const LEN = { get focus() { return prefs.focus * 60e3; }, get break() { return prefs.break * 60e3; } };
  let st = ls.get('hq-pomo', null) || { mode: 'focus', left: LEN.focus, endAt: null };
  $('pomoF').value = prefs.focus; $('pomoB').value = prefs.break; $('pomoAuto').checked = prefs.auto;
  const left = () => st.endAt ? Math.max(0, st.endAt - Date.now()) : st.left;
  const fmtT = ms => { const t = Math.ceil(ms / 1000); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
  const save = () => ls.set('hq-pomo', st);
  function draw() {
    const l = left(), run = !!st.endAt;
    $('pomoTime').textContent = fmtT(l);
    $('pomoMode').textContent = st.mode === 'focus' ? (run ? 'Focusing…' : 'Focus') : (run ? 'On a break' : 'Break');
    $('pomoBar').style.width = Math.max(0, Math.round((1 - l / LEN[st.mode]) * 100)) + '%';
    $('pomoGo').textContent = run ? 'Pause' : (l < LEN[st.mode] ? 'Resume' : 'Start');
    $('pomo').classList.toggle('running', run);
    $('pomo').querySelectorAll('[data-pm]').forEach(b => b.classList.toggle('on', b.dataset.pm === st.mode));
    const n = S && S.game.pomoDate === today() ? S.game.pomoCount : 0;
    $('pomoCount').textContent = n ? `${n} done today` : '';
    document.title = run ? `${fmtT(l)} · HQ` : 'HQ';
  }
  function set(mode) { st = { mode, left: LEN[mode], endAt: null }; save(); draw(); }
  function start() { if (!st.endAt) { st.endAt = Date.now() + st.left; save(); draw(); } }
  function pause() { if (st.endAt) { st = { ...st, left: left(), endAt: null }; save(); draw(); } }
  function finish() {
    const wasFocus = st.mode === 'focus'; sound('timer');
    if (wasFocus) { const d = today(), n = (S.game.pomoDate === d ? S.game.pomoCount : 0) + 1; S.game = { ...S.game, pomoDate: d, pomoCount: n }; api.setGame({ pomoDate: d, pomoCount: n }); api.notify('Focus block done', 'Take a break away from the screen.'); toast(`Focus block ${n} done. Break time.`); }
    else { api.notify('Break over', 'Start the next focus block when you\'re ready.'); toast('Break over.'); }
    set(wasFocus ? 'break' : 'focus'); if (wasFocus && prefs.auto) start();
  }
  const setLen = (key, el, max) => { const v = Math.round(Number(el.value)); if (!(v >= 1 && v <= max)) { el.value = prefs[key]; return; } prefs[key] = v; ls.set('hq-pomo-prefs', prefs); if (!st.endAt && st.mode === key) set(key); };
  $('pomoF').onchange = () => setLen('focus', $('pomoF'), 180);
  $('pomoB').onchange = () => setLen('break', $('pomoB'), 60);
  $('pomoAuto').onchange = () => { prefs.auto = $('pomoAuto').checked; ls.set('hq-pomo-prefs', prefs); };
  $('pomoGo').onclick = () => (st.endAt ? pause() : start());
  $('pomoReset').onclick = () => set(st.mode);
  $('pomo').querySelectorAll('[data-pm]').forEach(b => b.onclick = () => set(b.dataset.pm));
  setInterval(() => { if (st.endAt && left() <= 0) finish(); else if (st.endAt) draw(); }, 250);
  return { draw, set, start };
})();

// ---------- settings ----------
function openSettings() {
  const st = S.settings; view = { type: 'settings' };
  showOverlay(`<button class="x" type="button" id="close">Close</button><h2 id="pTitle">Settings</h2>
    <div class="field"><label for="eName">What HQ calls you</label><input id="eName" type="text" maxlength="40" value="${esc(st.name)}"></div>
    <div class="field"><label for="eHours">Check dashboards every (hours)</label><input id="eHours" type="number" min="1" max="24" value="${st.refreshHours}"></div>
    <div class="field"><label>System colour</label><div class="swatches" id="eAccent"></div></div>
    <div class="sub">Dashboards</div>
    <div class="row"><button type="button" class="pickFiles">Add files</button><button type="button" class="pickFolder">Add a folder</button></div>
    <form class="row urlForm"><input class="urlIn" type="text" placeholder="https://…"><button type="submit">Add link</button></form>
    <ul class="srcList" id="eSources">${sourcesHtml(st.sources)}</ul>
    <details class="small"><summary>How HQ reads dashboards</summary>
      <p>HQ looks for, in this order: an <b>HQ block</b>, elements marked <code>data-hq-task</code>, checkbox lists (<code>[x]</code> / <code>[ ]</code> lines too), and tables with a Task column plus Status, Due or checkboxes. Links become Connections.</p>
      <p>For exact results, add an HQ block to any dashboard (or ask Claude to):</p>
      <pre class="code">&lt;script type="application/json" id="hq-data"&gt;
{ "tasks": [
  { "title": "Write intro", "status": "doing", "due": "2026-12-10", "priority": "P1" },
  { "title": "Send invoice", "done": true }
] }
&lt;/script&gt;</pre>
      <p>Statuses: todo, doing, waiting, done. Dates: YYYY-MM-DD.</p></details>
    <div class="sub">Accounts to track</div>
    <div id="ePlatforms" class="plist">${st.platforms.map(platRow).join('')}</div>
    <div class="row"><button type="button" id="eAddPlat">Add an account</button></div>
    <div class="sub">Claude (optional)</div>
    <div class="field"><label for="eKey">Anthropic API key <span class="small">(only to read dashboards HQ can't understand)</span></label><input id="eKey" type="password" autocomplete="off" placeholder="${S.hasKey ? 'Saved. Paste to replace' : 'sk-ant-…'}"><button type="button" id="eKeySave">Save</button>${S.hasKey ? '<button type="button" id="eKeyDel">Remove</button>' : ''}</div>
    <div class="field"><label for="eAi">Let Claude read dashboards with no tasks found <span class="small">(only when they change)</span></label><input id="eAi" type="checkbox" ${st.aiRead ? 'checked' : ''}></div>
    <div class="sub">Other</div>
    <div class="field"><label for="eNt">Daily nudge at <span class="small">(empty = off)</span></label><input id="eNt" type="time" value="${esc(st.notifyTime)}"></div>
    <div class="field"><label for="eLs">Open HQ when Windows starts</label><input id="eLs" type="checkbox" ${st.launchAtStartup ? 'checked' : ''}></div>
    <div class="field"><label for="eKt">Keep running in the tray when closed</label><input id="eKt" type="checkbox" ${st.keepInTray ? 'checked' : ''}></div>
    <div class="field"><label for="eSnd">Sounds</label><input id="eSnd" type="checkbox" ${S.game.sound === false ? '' : 'checked'}></div>
    <div class="row"><button class="btn solid" type="button" id="eSave">Save</button><span class="small" id="eMsg"></span><button type="button" id="eReset" style="margin-left:auto">Start over…</button></div>`, false);
  let accent = st.accent;
  swatches($('eAccent'), accent, function pick(a) { accent = a; applyAccent(a); swatches($('eAccent'), a, pick); });
  wireSources($('panel'));
  wirePlats($('ePlatforms'), $('eAddPlat'));
  $('eKeySave').onclick = async () => { const v = $('eKey').value.trim(); if (v) { await api.setKey(v); $('eMsg').textContent = 'Key saved.'; } };
  if ($('eKeyDel')) $('eKeyDel').onclick = async () => { await api.setKey(''); openSettings(); };
  $('eReset').onclick = () => api.resetAll();
  $('eSave').onclick = async () => {
    await api.saveSettings({ name: $('eName').value, refreshHours: $('eHours').value, accent, platforms: readPlats($('ePlatforms')), aiRead: $('eAi').checked, notifyTime: $('eNt').value, launchAtStartup: $('eLs').checked, keepInTray: $('eKt').checked });
    await api.setGame({ sound: $('eSnd').checked });
    $('eMsg').textContent = 'Saved.';
  };
}
$('settingsBtn').onclick = openSettings;
$('refresh').onclick = () => api.refresh();

// ---------- draw ----------
function render() {
  if (!S) return;
  applyAccent(S.setupDone ? S.settings.accent : setupAccent);
  $('setup').hidden = S.setupDone; $('app').hidden = !S.setupDone;
  if (!S.setupDone) { renderSetup(); return; }
  renderHeader(); renderBanner(); renderSystem(); if (!editing) renderAccounts(); renderDocket(); renderLinks(); renderBoard(); pomo.draw();
  if (view && view.type === 'dash' && $('ov').classList.contains('open')) openDash(view.dashId);
  if (view && view.type === 'settings' && $('ov').classList.contains('open')) $('eSources').innerHTML = sourcesHtml(S.settings.sources);
  maybeAutoReport();
}
api.onState(s => { S = s; render(); });
api.getState().then(s => { S = s; setupAccent = s.settings.accent || 'violet'; lastDay = today(); render(); });
setInterval(() => { if (!S || !S.setupDone) return; if (today() !== lastDay) { lastDay = today(); render(); } else { renderHeader(); renderQuest(); maybeAutoReport(); } }, 60e3);
})();
