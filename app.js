// Quitt app logic. Kept out of index.html so the Content Security Policy can forbid inline scripts.
// Refuse to run inside a frame on another site (clickjacking).
if (window.top !== window.self) { document.body.textContent = 'Quitt kann nicht eingebettet werden.'; throw new Error('framed'); }
// Launch animation (D1): blue flood, then wipe up. Once per session; skipped for reduced motion.
(function(){
  let seen = false;
  try { seen = sessionStorage.getItem('quitt-opened') === '1'; sessionStorage.setItem('quitt-opened', '1'); } catch (e) {}
  if (seen || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const o = document.createElement('div');
  o.id = 'opener'; o.setAttribute('aria-hidden', 'true'); o.innerHTML = '<i></i>';
  document.body.appendChild(o);
  const done = () => o.remove();
  o.addEventListener('animationend', e => { if (e.target === o) done(); });
  setTimeout(done, 2500);
})();
{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const eur = n => new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(n);
// Local calendar date (not UTC), so entries after midnight get the right day.
const today = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const MAX_AMOUNT = 1000000;
// Cent-first entry: the digits in the field are the amount in cents (1250 -> 12,50).
const centsOf = raw => { const d = String(raw).replace(/\D/g, '').replace(/^0+/, ''); return d ? Number(d.slice(0, 12)) : 0; };
const fmtCents = c => (c / 100).toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const uid = () => 'i' + Math.random().toString(36).slice(2,10);
const fmtDate = d => d ? new Date(d + 'T00:00').toLocaleDateString('de-DE',{day:'2-digit',month:'2-digit',year:'numeric'}) : '';
const r2 = n => Math.round(n*100)/100;
const SHADES = ['#2f5bff','#3a3f47','#8fa6ff','#9aa1ab','#d9dee7'];

let state;
state = {items: [], lists: []}; // filled from the server on start
// Normalise older saves: ensure lists exist and drop fields no longer used.
function migrate() {
  // Accept only well-formed data, whatever is stored (older versions, edited storage, bad server data).
  if (!state || typeof state !== 'object' || Array.isArray(state)) state = {};
  delete state.sample;
  state.lists = (Array.isArray(state.lists) ? state.lists : [])
    .filter(l => l && typeof l.id === 'string')
    .map(l => ({id: l.id, name: String(l.name ?? '').slice(0, 60)}));
  if (!state.lists.length) state.lists = [{id: 'l1', name: 'Privat'}];
  state.items = (Array.isArray(state.items) ? state.items : [])
    .filter(i => i && typeof i.id === 'string' && i.dir !== 'owe' && !i.id.startsWith('sample') && Number.isFinite(+i.amount));
  for (const i of state.items) {
    if (!i.note && i.person) i.note = i.person;
    delete i.dir; delete i.person;
    i.note = typeof i.note === 'string' ? i.note.slice(0, 120) : '';
    i.amount = r2(+i.amount);
    i.done = !!i.done;
    if (!state.lists.some(l => l.id === i.list)) i.list = state.lists[0].id;
  }
  if (!state.lists.some(l => l.id === state.current)) state.current = state.lists[0].id;
}
migrate();

let ringSel = null; // list id highlighted in the ring (not saved)
let screen = 'dash', view = 'open', saveTimer = null;
const listOf = id => state.lists.find(l => l.id === id);
const openItems = (listId) => state.items.filter(i => !i.done && (!listId || i.list === listId));
const sumOf = items => r2(items.reduce((s, i) => s + i.amount, 0));

// ---- Overview (ring) ----
function renderDash() {
  const open = openItems();
  const per = {};
  // One ring segment per list (each list stands for a person); the 5th shade is shared by the rest.
  for (const i of open) per[i.list] = r2((per[i.list] || 0) + i.amount);
  const people = Object.entries(per).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  if (ringSel && !listOf(ringSel)) ringSel = null; // empty lists can be selected too
  const total = people.reduce((s, [, v]) => s + Math.abs(v), 0);
  let acc = 0;
  const gap = people.length > 1 ? 0.8 : 0;
  const segs = people.map(([id, v], k) => {
    const p = total ? Math.abs(v) / total * 100 : 0;
    const on = !ringSel || ringSel === id;
    const seg = `<circle data-seg="${esc(id)}" opacity="${on ? 1 : .3}" cx="21" cy="21" r="15.9155" fill="none" stroke="${SHADES[Math.min(k, 4)]}" stroke-width="${ringSel === id ? 6 : 4}" stroke-dasharray="${Math.max(p - gap, 0.1)} ${100 - Math.max(p - gap, 0.1)}" stroke-dashoffset="${-acc}"/>`;
    acc += p; return seg;
  }).join('');
  const rank = Object.fromEntries(people.map(([id], k) => [id, k]));
  const lists = state.lists.slice().sort((a, b) => (per[b.id] || 0) - (per[a.id] || 0) || state.lists.indexOf(a) - state.lists.indexOf(b)).map(l => {
    const o = openItems(l.id); const k = rank[l.id];
    const dot = k === undefined ? '<span class="dot" style="background:none;border:1.5px solid var(--bd)"></span>' : `<span class="dot" style="background:${SHADES[Math.min(k, 4)]}"></span>`;
    const cls = ringSel ? (ringSel === l.id ? ' sel' : ' dim') : '';
    const main = `data-seg="${esc(l.id)}"`; // same behaviour for every row; › opens the list
    return `<div class="lrow${cls}"><button class="main" ${main}><span>${dot}${esc(l.name)}</span><span class="n">${esc(eur(per[l.id] || 0))}</span></button><button class="go" data-open="${esc(l.id)}" aria-label="${esc(l.name)} öffnen">›</button></div>`;
  }).join('');
  const selAmt = ringSel ? (per[ringSel] || 0) : 0;
  const mid = ringSel
    ? `<span class="lab" style="margin:0">${esc(listOf(ringSel).name)}</span><b>${esc(eur(selAmt))}</b>`
    : `<span class="lab" style="margin:0">Schulden gesamt</span><b>${esc(eur(sumOf(open)))}</b>`;
  $('app').innerHTML = `<header><h1>Übersicht</h1><span class="save" id="save"></span></header>
  <div class="card">
    <div class="ring"><svg viewBox="0 0 42 42" role="img" aria-label="Offene Beträge nach Person"><circle cx="21" cy="21" r="15.9155" fill="none" stroke="#e6e9ef" stroke-width="4"/>${segs}</svg>
      <div class="mid" style="pointer-events:none">${mid}</div></div>
    ${lists}<button class="addl" id="addList">+ Neue Liste</button>
  </div>`;
}


// ---- List view (tick-off rows) ----
function renderList() {
  openRow = null;
  const l = listOf(state.current);
  const mine = state.items.filter(i => i.list === l.id);
  const nOpen = mine.filter(i => !i.done).length, nDone = mine.length - nOpen;
  // Stable order: newest first, ties broken by entry order so rows never swap places.
  const pos = new Map(state.items.map((x, n) => [x.id, n]));
  const key = i => (view === 'done' ? (i.settled || i.date) : i.date) || '';
  const items = mine.filter(i => view === 'done' ? i.done : !i.done)
    .sort((a, b) => key(a) === key(b) ? pos.get(b.id) - pos.get(a.id) : (key(a) < key(b) ? 1 : -1));
  $('app').innerHTML = `<header style="min-height:0;margin:0"><span class="save" id="save"></span></header>
  <div class="trow"><button class="title" id="pickList" aria-haspopup="dialog">${esc(l.name)}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
  <button class="share" id="share" aria-label="Exportieren"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/></svg></button></div>
  <div class="card" style="margin-top:12px"><div class="lab">Schuldet mir</div><b style="font-size:clamp(22px,6vw,28px);font-weight:500" class="n">${esc(eur(sumOf(mine.filter(i => !i.done))))}</b></div>
  <div class="chips" role="group" aria-label="Ansicht">${[['open',`Offen (${nOpen})`],['done',`Erledigt (${nDone})`]].map(([k,lab]) => `<button data-v="${k}" aria-pressed="${view===k}">${lab}</button>`).join('')}${view === 'done' && nDone ? '<button class="clear" id="clearDone">Leeren</button>' : ''}</div>
  <div class="list">${items.length ? items.map(i => `<div class="row${i.done?' done':''}" data-row="${esc(i.id)}"><button class="rdel" data-swdel="${esc(i.id)}" tabindex="-1">Löschen</button><div class="rc">
    <button class="tick" data-tick="${esc(i.id)}" aria-label="${i.done?'Wieder öffnen':'Als beglichen abhaken'}"><i></i></button>
    <button class="body" data-edit="${esc(i.id)}"><span><span class="who">${i.note ? esc(i.note) : '<em>Unbekannt</em>'}</span><span class="dir">${i.done && i.settled ? 'beglichen am ' + esc(fmtDate(i.settled)) : 'seit ' + esc(fmtDate(i.date))}</span></span><span class="amt n">${esc(eur(i.amount))}</span></button></div></div>`).join('')
    : `<div class="empty">${view === 'open' ? 'Nichts offen in dieser Liste.' : 'Noch nichts abgehakt.'}</div>`}</div>`;
}

let saveText = '';
// ---- Motion: one easing for everything; skipped when the user prefers reduced motion ----
const EASE = 'cubic-bezier(.32,.72,0,1)';
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let shownScreen = null, newItemId = null;
function afterRender() {
  const bar = document.querySelector('.tabbar');
  if (bar) bar.dataset.at = screen;
  const prev = shownScreen;
  shownScreen = screen;
  const added = newItemId;
  newItemId = null;
  if (calm()) return;
  // Screen change: the new screen slides in from the side it comes from.
  if (prev && prev !== screen) $('app').animate([{opacity: 0, transform: `translateX(${screen === 'list' ? 28 : -28}px)`}, {opacity: 1, transform: 'none'}], {duration: 380, easing: EASE});
  // Ring grows and the total counts up when the overview is entered or behind the launch animation.
  const intro = !!$('opener');
  if (screen === 'dash' && (intro || (prev && prev !== 'dash'))) growRing(intro ? 900 : 0);
  // A freshly added item slides into the list.
  const row = added && document.querySelector(`[data-row="${CSS.escape(added)}"]`);
  if (row) { const h = row.offsetHeight; row.animate([{height: '0px', opacity: 0}, {height: h + 'px', opacity: 1}], {duration: 380, easing: EASE}); }
}
function growRing(delay) {
  document.querySelectorAll('.ring circle[data-seg]').forEach(c => {
    c.animate([{strokeDasharray: '0 100'}, {strokeDasharray: c.getAttribute('stroke-dasharray')}], {duration: 900, delay, easing: EASE, fill: 'backwards'});
  });
  const b = document.querySelector('.ring .mid b');
  if (!b || ringSel) return;
  const end = sumOf(openItems()), t0 = performance.now() + delay;
  const step = t => {
    if (!b.isConnected) return;
    const p = Math.max(0, Math.min(1, (t - t0) / 900));
    b.textContent = eur(r2(end * (1 - Math.pow(1 - p, 3))));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// Ticked row: the check pops, then the row folds away before the view re-renders.
function tickOut(row, done) {
  row.classList.toggle('done', done);
  row.style.pointerEvents = 'none';
  const dot = row.querySelector('.tick i');
  if (dot) dot.animate([{transform: 'scale(.7)'}, {transform: 'scale(1.12)'}, {transform: 'scale(1)'}], {duration: 300, easing: EASE});
  const h = row.offsetHeight;
  let finished = false;
  const finish = () => { if (!finished) { finished = true; render(); } };
  row.animate([{height: h + 'px', opacity: 1}, {height: '0px', opacity: 0}], {duration: 320, delay: 280, easing: EASE, fill: 'forwards'}).onfinish = finish;
  setTimeout(finish, 700); // safety net if the animation never reports back
}

function render() {
  (screen === 'list' ? renderList : renderDash)();
  if ($('save')) $('save').textContent = saveText;
  $('tabDash').setAttribute('aria-current', screen === 'dash');
  $('tabList').setAttribute('aria-current', screen === 'list');
  afterRender();
}

// ---- Persistence (on this device only) ----
// Only problems are shown; normal saving stays silent.
function setSave(t) { saveText = t || ''; const el = $('save'); if (el) el.textContent = saveText; }
const DATA_KEY = 'quitt-data';
function load() {
  try {
    const raw = localStorage.getItem(DATA_KEY);
    state = raw ? JSON.parse(raw) : {lists: [], items: []};
    migrate(); render(); setSave('');
  } catch (e) { migrate(); render(); setSave('Speicher nicht verfügbar'); }
}
function persist() {
  try { localStorage.setItem(DATA_KEY, JSON.stringify(state)); setSave(''); }
  catch (e) { setSave('Speichern fehlgeschlagen – Speicher voll?'); }
}
// Keep several open tabs/windows in sync.
window.addEventListener('storage', e => { if (e.key === DATA_KEY) load(); });
// Ask the browser not to evict the data (granted automatically for installed apps on most systems).
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
function commit() { render(); persist(); }

// ---- Sheets ----
function openSheet(html) { $('sheet').innerHTML = html; $('sheet').scrollTop = 0; $('shade').classList.add('on'); document.body.style.overflow = 'hidden'; const f = $('sheet').querySelector('input'); if (f) f.focus(); }
function closeSheet() { $('shade').classList.remove('on'); document.body.style.overflow = ''; }

function itemForm(item) {
  const isNew = !item;
  // Preselect: the open list in the list view; on the overview the list selected in the ring, else the last used one.
  const has = id => state.lists.some(l => l.id === id);
  const lastList = screen === 'list' ? state.current : (ringSel && has(ringSel) ? ringSel : has(state.lastList) ? state.lastList : state.current);
  const d = item || {note: '', amount: '', list: lastList};
  openSheet(`<h2>${isNew ? 'Neuer Posten' : 'Posten bearbeiten'}</h2>
  <form class="f" id="ef" autocomplete="off">
    ${state.lists.length > 1 ? `<label>Liste<select id="fList">${state.lists.map(l => `<option value="${esc(l.id)}"${l.id === d.list ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>` : ''}
    <label>Betrag (€)<span class="amtWrap"><input id="fAmount" name="amount-${Date.now()}" autocomplete="off" type="text" inputmode="numeric" value="${fmtCents(d.amount === '' ? 0 : Math.round(d.amount * 100))}"><i aria-hidden="true">€</i></span><span id="fErr" class="err" hidden>Bitte einen Betrag über 0 eingeben (max. 1.000.000 €).</span></label>
    <div class="noteWrap"><label>Wofür (optional)<input id="fNote" maxlength="120" name="note-${Date.now()}" value="${esc(d.note)}" placeholder="Konzertkarten" autocomplete="off" autocorrect="off" spellcheck="false"></label><div id="fSugg" class="sugg" hidden></div></div>
    <div class="acts">${isNew ? '' : '<button type="button" class="btn warn" id="del">Löschen</button>'}<button type="button" class="btn ghost" data-close>Abbrechen</button><button class="btn">${isNew ? 'Hinzufügen' : 'Speichern'}</button></div>
  </form>`);
  // Every edit re-reads the digits, so typing appends a cent digit and backspace drops the last one.
  const amt = $('fAmount');
  let lastCents = centsOf(amt.value);
  const paint = () => { amt.value = fmtCents(lastCents); amt.classList.toggle('zero', !lastCents); };
  const toEnd = () => requestAnimationFrame(() => { const n = amt.value.length; amt.setSelectionRange(n, n); });
  amt.oninput = () => {
    $('fErr').hidden = true;
    const c = centsOf(amt.value);
    if (c <= MAX_AMOUNT * 100) lastCents = c;
    paint(); toEnd();
  };
  // Where supported, handle keys directly so the caret position never matters.
  amt.addEventListener('beforeinput', e => {
    if (e.inputType.startsWith('delete')) { e.preventDefault(); lastCents = Math.floor(lastCents / 10); }
    else if (e.inputType.startsWith('insert') && e.data != null) {
      e.preventDefault();
      for (const ch of e.data.replace(/\D/g, '')) { const c = lastCents * 10 + Number(ch); if (c <= MAX_AMOUNT * 100) lastCents = c; }
    } else return;
    $('fErr').hidden = true; paint(); toEnd();
  });
  amt.onfocus = toEnd; amt.onclick = toEnd;
  paint(); toEnd();
  // Suggestions for "Wofür" from earlier entries: most used first, then most recent.
  const notes = new Map();
  state.items.forEach((i, n) => { const t = (i.note || '').trim(); if (!t) return; const k = t.toLowerCase(); const e = notes.get(k) || {text: t, count: 0, last: 0}; e.count++; e.last = n; notes.set(k, e); });
  const ranked = [...notes.values()].sort((a, b) => b.count - a.count || b.last - a.last);
  const showSugg = () => {
    const v = $('fNote').value.trim().toLowerCase();
    // Only entries that start with the typed text.
    const hits = !v ? [] : ranked.filter(e => e.text.toLowerCase() !== v && e.text.toLowerCase().startsWith(v)).slice(0, 3);
    $('fSugg').innerHTML = hits.slice().reverse().map(e =>
      `<button type="button" data-sugg="${esc(e.text)}"><b>${esc(e.text.slice(0, v.length))}</b>${esc(e.text.slice(v.length))}</button>`).join('');
    $('fSugg').hidden = !hits.length;
  };
  $('fNote').oninput = showSugg;
  $('fNote').onfocus = showSugg;
  $('fNote').onblur = () => setTimeout(() => { $('fSugg').hidden = true; }, 150);
  // pointerdown + preventDefault keeps the keyboard open while picking a suggestion.
  $('fSugg').onpointerdown = e => { const b = e.target.closest('[data-sugg]'); if (!b) return; e.preventDefault(); $('fNote').value = b.dataset.sugg; $('fSugg').hidden = true; };
  $('fSugg').onclick = e => { const b = e.target.closest('[data-sugg]'); if (b) { $('fNote').value = b.dataset.sugg; $('fSugg').hidden = true; } };
  $('ef').onsubmit = e => {
    e.preventDefault();
    const amount = centsOf($('fAmount').value) / 100;
    if (!(amount > 0) || amount > MAX_AMOUNT) { $('fErr').hidden = false; $('fAmount').focus(); return; }
    const vals = {note: $('fNote').value.trim(), amount, list: $('fList') ? $('fList').value : d.list};
    if (isNew) { newItemId = uid(); state.items.push({id: newItemId, done: false, date: today(), ...vals}); state.lastList = vals.list; }
    else Object.assign(state.items.find(x => x.id === d.id), vals);
    closeSheet(); commit();
  };
  const del = $('del');
  if (del) del.onclick = () => { state.items = state.items.filter(x => x.id !== d.id); closeSheet(); commit(); };
}

// fromPicker: opened from "Liste wählen" – return there afterwards.
function listForm(l, fromPicker) {
  const isNew = !l;
  openSheet(`<h2>${isNew ? 'Neue Liste' : 'Liste ändern'}</h2>
  <form class="f" id="lf"><label>Name<input id="lName" required maxlength="60" value="${esc(l ? l.name : '')}" placeholder="WG" autocomplete="off"></label>
  <div class="acts">${!isNew && state.lists.length > 1 ? '<button type="button" class="btn warn" id="delList">Löschen</button>' : ''}<button type="button" class="btn ghost" data-close>Abbrechen</button><button class="btn">${isNew ? 'Anlegen' : 'Speichern'}</button></div></form>`);
  $('lf').onsubmit = e => {
    e.preventDefault();
    const name = $('lName').value.trim(); if (!name) return;
    // New list: keep the current screen and list; from the picker, show the picker again.
    if (isNew) { state.lists.push({id: uid(), name}); commit(); if (fromPicker) pickerSheet(); else closeSheet(); }
    else { l.name = name; closeSheet(); commit(); }
  };
  const del = $('delList');
  if (del) del.onclick = () => {
    state.lists = state.lists.filter(x => x.id !== l.id);
    state.items = state.items.filter(i => i.list !== l.id);
    if (state.current === l.id) state.current = state.lists[0].id;
    closeSheet(); commit(); // stay in the list view, showing the next list
  };
}

// Picker for the list view: choose, rename or add a list.
function pickerSheet() {
  openSheet(`<h2>Liste wählen</h2>
  ${state.lists.map(l => {
    const amt = r2(openItems(l.id).reduce((s, i) => s + i.amount, 0));
    const cur = l.id === state.current;
    return `<div class="pk${cur ? ' cur' : ''}"><button class="pick" data-pick="${esc(l.id)}"><b>${esc(l.name)}${cur ? ' ✓' : ''}</b><span>${esc(eur(amt))}</span></button><button class="ed" data-ren="${esc(l.id)}">Ändern</button></div>`;
  }).join('')}
  <button class="addl" id="pickAdd">+ Neue Liste</button>`);
  $('sheet').querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { state.current = b.dataset.pick; view = 'open'; closeSheet(); commit(); window.scrollTo(0, 0); });
  $('sheet').querySelectorAll('[data-ren]').forEach(b => b.onclick = () => listForm(listOf(b.dataset.ren)));
  $('pickAdd').onclick = () => listForm(null, true);
}

// ---- Export (per list) ----
const fileSafe = n => String(n).replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '-') || 'Liste';
const num = n => n.toFixed(2).replace('.', ',');
// Prefix cells Excel would read as formulas (CSV injection), then quote as needed.
const csvCell = v => { let x = String(v ?? ''); if (/^[=+\-@\t\r]/.test(x)) x = "'" + x; return /[;"\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; };
function listCsv(l) {
  const rows = state.items.filter(i => i.list === l.id).sort((a, b) => a.date === b.date ? 0 : (a.date < b.date ? -1 : 1));
  const lines = [['Liste', 'Wofür', 'Betrag (EUR)', 'Status', 'Erstellt', 'Beglichen am']]
    .concat(rows.map(i => [l.name, i.note || 'Unbekannt', num(i.amount), i.done ? 'Erledigt' : 'Offen', fmtDate(i.date), i.done ? fmtDate(i.settled) : '']));
  // BOM + semicolons so Excel (German locale) opens it cleanly.
  return '\ufeff' + lines.map(r => r.map(csvCell).join(';')).join('\r\n');
}
// Real .xlsx via SheetJS (mini build), loaded on first use.
// ---- Minimal XLSX writer (uncompressed ZIP + SpreadsheetML), no dependencies ----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const joinBytes = parts => { const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
function zipStore(files) {
  const enc = new TextEncoder(), local = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
    h.setUint16(12, 33, true); // DOS date 1980-01-01
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
    local.push(new Uint8Array(h.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint16(14, 33, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const size = central.reduce((s, p) => s + p.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, size, true); e.setUint32(16, offset, true);
  return joinBytes([...local, ...central, new Uint8Array(e.buffer)]);
}
// Strip characters XML cannot carry, then escape markup.
const xmlEsc = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '').replace(/[<>&"]/g, c => ({'<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;'}[c]));
function listXlsx(l) {
  const rows = state.items.filter(i => i.list === l.id).sort((a, b) => a.date === b.date ? 0 : (a.date < b.date ? -1 : 1));
  const aoa = [['Liste', 'Wofür', 'Betrag (EUR)', 'Status', 'Erstellt', 'Beglichen am']]
    .concat(rows.map(i => [l.name, i.note || 'Unbekannt', i.amount, i.done ? 'Erledigt' : 'Offen', fmtDate(i.date), i.done ? fmtDate(i.settled) : '']));
  aoa.push([], ['', 'Offen gesamt', r2(rows.filter(i => !i.done).reduce((s, i) => s + i.amount, 0))]);
  // Text is always written as inline strings, so nothing can turn into a formula.
  const cell = (v, r, c) => {
    const ref = String.fromCharCode(65 + c) + r;
    if (typeof v === 'number') return `<c r="${ref}" s="1"><v>${v}</v></c>`;
    return v === '' ? '' : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
  };
  const sheetRows = aoa.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, r + 1, c)).join('')}</row>`).join('');
  const cols = [14, 26, 14, 10, 12, 14].map((w, k) => `<col min="${k + 1}" max="${k + 1}" width="${w}" customWidth="1"/>`).join('');
  const sheetName = xmlEsc(String(l.name).replace(/[\\/?*\[\]:]/g, '').slice(0, 31) || 'Liste');
  const NS = 'http://schemas.openxmlformats.org';
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  return zipStore([
    {name: '[Content_Types].xml', text: head + `<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`},
    {name: '_rels/.rels', text: head + `<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`},
    {name: 'xl/workbook.xml', text: head + `<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets></workbook>`},
    {name: 'xl/_rels/workbook.xml.rels', text: head + `<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`},
    {name: 'xl/styles.xml', text: head + `<styleSheet xmlns="${NS}/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;€&quot;"/></numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`},
    {name: 'xl/worksheets/sheet1.xml', text: head + `<worksheet xmlns="${NS}/spreadsheetml/2006/main"><cols>${cols}</cols><sheetData>${sheetRows}</sheetData></worksheet>`},
  ]);
}
const MIME = {csv: 'text/csv', // no charset parameter: iOS would then save the file as .txt
  pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
// ---- Minimal PDF writer (Helvetica, WinAnsi encoding), no dependencies ----
const CP1252 = {'€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '•': 0x95, '–': 0x96, '—': 0x97, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94};
const pdfBytes = s => Uint8Array.from([...String(s)], c => { const n = c.codePointAt(0); return CP1252[c] ?? (n < 256 ? n : 63); });
const pdfEsc = s => String(s).replace(/[\\()]/g, m => '\\' + m).replace(/[\r\n\t]+/g, ' ');
// Rough Helvetica advance widths, enough to right-align amounts.
const pdfWidth = (s, size) => [...String(s)].reduce((w, c) => w + (/[ ,. ]/.test(c) ? 278 : 556), 0) * size / 1000;
function listPdf(l) {
  // Layout follows DIN 5008 form B (A4, mm grid): open items with total, then paid items in grey.
  const byDate = k => (a, b) => (a[k] || '') === (b[k] || '') ? 0 : ((a[k] || '') < (b[k] || '') ? -1 : 1);
  const open = state.items.filter(i => i.list === l.id && !i.done).sort(byDate('date'));
  const paid = state.items.filter(i => i.list === l.id && i.done).sort(byDate('settled'));
  const money = n => n.toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2}) + ' €';
  const W = 595.28, H = 841.89, mm = v => v * 72 / 25.4, top = v => H - mm(v);
  const L = mm(25), R = mm(190), pages = [];
  const INK = '0.08 0.09 0.11 rg', GREY = '0.6 0.63 0.67 rg', MUTE = '0.48 0.5 0.54 rg', BLUE = '0.18 0.36 1 rg';
  let ops = [], y = 0;
  const text = (x, s, size, bold) => ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${pdfEsc(s)}) Tj ET`);
  const right = (s, size, bold) => text(R - pdfWidth(s, size), s, size, bold);
  const rule = dark => ops.push(`${dark ? '0.08 0.09 0.11 RG 1 w' : '0.77 0.79 0.83 RG 0.8 w'} ${L.toFixed(1)} ${y.toFixed(1)} m ${R.toFixed(1)} ${y.toFixed(1)} l S`);
  const marks = () => {
    ops.push('0.6 0.63 0.67 RG 0.8 w');
    for (const [at, len] of [[105, 5], [148.5, 7], [210, 5]]) ops.push(`${mm(3).toFixed(1)} ${top(at).toFixed(1)} m ${mm(3 + len).toFixed(1)} ${top(at).toFixed(1)} l S`);
  };
  const newPage = () => { if (ops.length) pages.push(ops.join('\n')); ops = [INK]; marks(); y = top(20); };
  const room = need => { if (y - need < mm(25)) newPage(); };
  const short = s => s.length > 48 ? s.slice(0, 47) + '…' : s;
  const section = (title, color, dark) => { room(mm(18)); ops.push(color); text(L, title, 10, true); ops.push(INK); y -= mm(2.5); rule(dark); y -= mm(6); };
  const row = (pos, note, date, amount, color) => {
    room(mm(8)); ops.push(color);
    text(L, pos, 10); text(mm(40), short(note || 'Unbekannt'), 10); text(mm(135), date, 10); right(money(amount), 10);
    ops.push(INK); y -= mm(7);
  };
  newPage();
  y = top(62);
  ops.push(MUTE); text(mm(125), 'Datum', 9); ops.push(INK);
  text(mm(185) - pdfWidth(fmtDate(today()), 9), fmtDate(today()), 9);
  y = top(103.4);
  section('Offen', BLUE, true);
  open.forEach((i, n) => row(String(n + 1), i.note, fmtDate(i.date), i.amount, INK));
  room(mm(10)); y += mm(4.5); rule(true); y -= mm(6);
  text(mm(135), 'Offen gesamt', 10, true); right(money(sumOf(open)), 10, true);
  if (paid.length) {
    y -= mm(14);
    section('Bezahlt', MUTE, false);
    paid.forEach(i => row('–', i.note, i.settled ? 'am ' + fmtDate(i.settled) : '', i.amount, GREY));
  }
  pages.push(ops.join('\n'));
  // Objects: 1 catalog, 2 page tree, 3/4 fonts, then page + content stream per page.
  const objs = [null, '<< /Type /Catalog /Pages 2 0 R >>', '',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
  const kids = [];
  pages.forEach(c => {
    const p = objs.length;
    kids.push(`${p} 0 R`);
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W.toFixed(2)} ${H.toFixed(2)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${p + 1} 0 R >>`);
    objs.push({stream: pdfBytes(c)});
  });
  objs[2] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages.length} >>`;
  const parts = [], off = [];
  let len = 0;
  const put = b => { parts.push(b); len += b.length; };
  put(pdfBytes('%PDF-1.4\n%âãÏÓ\n'));
  for (let n = 1; n < objs.length; n++) {
    off[n] = len;
    const o = objs[n];
    if (o.stream) { put(pdfBytes(`${n} 0 obj\n<< /Length ${o.stream.length} >>\nstream\n`)); put(o.stream); put(pdfBytes('\nendstream\nendobj\n')); }
    else put(pdfBytes(`${n} 0 obj\n${o}\nendobj\n`));
  }
  const xref = len;
  let tail = `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let n = 1; n < objs.length; n++) tail += String(off[n]).padStart(10, '0') + ' 00000 n \n';
  put(pdfBytes(tail + `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
  const out = new Uint8Array(len);
  let p = 0;
  for (const b of parts) { out.set(b, p); p += b.length; }
  return out;
}
// Offer the file via the native share sheet (iOS "Teilen"); fall back to a download.
async function shareFile(filename, data, fallback) {
  let file = null;
  try { file = new File([data], filename, {type: MIME[filename.split('.').pop()] || 'application/octet-stream'}); } catch (e) {}
  if (file && navigator.canShare && navigator.canShare({files: [file]})) {
    try { await navigator.share({files: [file]}); closeSheet(); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  fallback();
}
// Plain browser download (works because the page is not sandboxed when self-hosted).
function saveFile(filename, data) {
  const url = URL.createObjectURL(new Blob([data], {type: MIME[filename.split('.').pop()] || 'application/octet-stream'}));
  const a = document.createElement('a'); a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  closeSheet();
}
function exportSheet() {
  const l = listOf(state.current);
  const ico = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  openSheet(`<h2>Export</h2>
  <div class="opts">
    <button class="opt" id="exXlsx">${ico('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 9h16M4 15h16M10 3v18"/>')}<span>Excel</span></button>
    <button class="opt" id="exPdf">${ico('<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 13h6M9 17h6"/>')}<span>PDF</span></button>
    <button class="opt" id="exCsv">${ico('<path d="M5 6h14M5 12h14M5 18h14"/>')}<span>CSV</span></button>
  </div>
  <div class="acts" style="margin-top:14px"><button class="btn ghost" data-close>Schließen</button></div>`);
  const base = `Quitt-${fileSafe(l.name)}-${today()}`;
  $('exXlsx').onclick = () => { const data = listXlsx(l); shareFile(base + '.xlsx', data, () => saveFile(base + '.xlsx', data)); };
  $('exPdf').onclick = () => { const data = listPdf(l); shareFile(base + '.pdf', data, () => saveFile(base + '.pdf', data)); };
  $('exCsv').onclick = () => { const data = listCsv(l); shareFile(base + '.csv', data, () => saveFile(base + '.csv', data)); };
}

// ---- Swipe left to delete (list view) ----
const SWIPE_W = 88;
let openRow = null, drag = null, justSwiped = false;
function setX(row, x) { row.querySelector('.rc').style.transform = x ? `translateX(${x}px)` : ''; row.classList.toggle('show', !!x); }
function closeSwipe() { if (openRow) { const r = document.querySelector(`[data-row="${CSS.escape(openRow)}"]`); if (r) setX(r, 0); openRow = null; } }
$('app').addEventListener('pointerdown', e => {
  const row = e.target.closest('.row[data-row]');
  if (!row || e.target.closest('.rdel')) return;
  drag = {row, id: row.dataset.row, x0: e.clientX, y0: e.clientY, base: openRow === row.dataset.row ? -SWIPE_W : 0, dx: 0, active: false};
});
$('app').addEventListener('pointermove', e => {
  if (!drag) return;
  const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
  if (!drag.active) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { drag = null; return; } // vertical scroll
    if (Math.abs(dx) < 10) return;
    drag.active = true; drag.row.classList.add('dragging');
    if (openRow && openRow !== drag.id) closeSwipe();
  }
  drag.dx = dx;
  setX(drag.row, Math.max(-SWIPE_W - 20, Math.min(0, drag.base + dx)));
});
function endDrag() {
  if (!drag) return;
  const d = drag; drag = null;
  if (!d.active) return;
  d.row.classList.remove('dragging');
  const open = d.base + d.dx < -SWIPE_W / 2;
  setX(d.row, open ? -SWIPE_W : 0);
  openRow = open ? d.id : null;
  justSwiped = true; setTimeout(() => { justSwiped = false; }, 50); // swallow the click after a swipe
}
$('app').addEventListener('pointerup', endDrag);
$('app').addEventListener('pointercancel', endDrag);

// ---- Clear done items of the current list (with confirmation) ----
function clearDoneSheet() {
  const done = state.items.filter(i => i.list === state.current && i.done);
  openSheet(`<h2>Erledigte leeren?</h2>
  <p style="margin:-6px 0 16px;color:var(--se)">${done.length === 1 ? '1 erledigter Posten wird' : done.length + ' erledigte Posten werden'} endgültig gelöscht.</p>
  <div class="acts"><button class="btn ghost" data-close>Abbrechen</button><button class="btn warn" id="clearOk">Löschen</button></div>`);
  $('clearOk').onclick = () => { state.items = state.items.filter(i => !(i.list === state.current && i.done)); closeSheet(); commit(); };
}

// ---- Events (delegated, since views re-render) ----
$('app').onclick = e => {
  const t = e.target;
  const seg = t.closest('[data-seg]');
  if (seg) { ringSel = ringSel === seg.dataset.seg ? null : seg.dataset.seg; render(); return; }
  const open = t.closest('[data-open]');
  if (open) { state.current = open.dataset.open; screen = 'list'; view = 'open'; render(); window.scrollTo(0, 0); return; }
  if (t.closest('#addList')) return listForm(null);
  if (t.closest('#pickList')) return pickerSheet();
  if (t.closest('#share')) return exportSheet();
  const v = t.closest('[data-v]');
  if (v) { view = v.dataset.v; render(); return; }
  const sw = t.closest('[data-swdel]');
  if (sw) { state.items = state.items.filter(x => x.id !== sw.dataset.swdel); openRow = null; commit(); return; }
  if (t.closest('#clearDone')) return clearDoneSheet();
  // A tap while a row is swiped open just closes it.
  if (openRow || justSwiped) { if (!justSwiped) closeSwipe(); return; }
  const tick = t.closest('[data-tick]');
  if (tick) {
    const i = state.items.find(x => x.id === tick.dataset.tick); i.done = !i.done; i.settled = i.done ? today() : undefined;
    const row = tick.closest('.row');
    if (calm() || !row) commit(); else { persist(); tickOut(row, i.done); }
    return;
  }
  const ed = t.closest('[data-edit]');
  if (ed) itemForm(state.items.find(x => x.id === ed.dataset.edit));
};
$('add').onclick = () => itemForm(null);
$('tabDash').onclick = () => { screen = 'dash'; render(); window.scrollTo(0, 0); };
$('tabList').onclick = () => { screen = 'list'; view = 'open'; render(); window.scrollTo(0, 0); };
$('shade').onclick = e => { if (e.target === $('shade') || e.target.closest('[data-close]')) closeSheet(); };
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

render();
load();
// iOS ignores user-scalable=no: block pinch zoom explicitly (double-tap zoom is off via touch-action).
['gesturestart', 'gesturechange', 'gestureend'].forEach(t => document.addEventListener(t, e => e.preventDefault(), {passive: false}));
// Installable app (PWA): cache the app shell for instant start.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
