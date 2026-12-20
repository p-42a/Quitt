// Quitt app logic. Kept out of index.html so the Content Security Policy can forbid inline scripts.
// Refuse to run inside a frame on another site (clickjacking).
if (window.top !== window.self) { document.body.textContent = 'Quitt kann nicht eingebettet werden.'; throw new Error('framed'); }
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
const SHADES = ['#1d1d1b','#e8865f','#4f8f5c','#3c6fb0','#b9b9b2'];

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

let selList = null; // list card selected on the overview (not saved)
let screen = 'dash', view = 'open', saveTimer = null;
const listOf = id => state.lists.find(l => l.id === id);
const openItems = (listId) => state.items.filter(i => !i.done && (!listId || i.list === listId));
const sumOf = items => r2(items.reduce((s, i) => s + i.amount, 0));

// ---- Overview (total, list cards) ----
function renderDash() {
  const open = openItems();
  const per = {};
  for (const i of open) per[i.list] = r2((per[i.list] || 0) + i.amount);
  // Lists with money owed, largest first; each gets a colour dot (the 5th colour is shared by the rest).
  const people = Object.entries(per).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  if (selList && !listOf(selList)) selList = null; // empty lists can be selected too
  const rank = Object.fromEntries(people.map(([id], k) => [id, k]));
  const colour = id => rank[id] === undefined ? 'var(--bd)' : SHADES[Math.min(rank[id], 4)];
  const lists = state.lists.slice().sort((a, b) => (per[b.id] || 0) - (per[a.id] || 0) || state.lists.indexOf(a) - state.lists.indexOf(b)).map(l => {
    const v = per[l.id] || 0;
    return `<button class="cd${selList === l.id ? ' on' : ''}" data-seg="${esc(l.id)}"><span class="nm"><span class="dot" style="background:${colour(l.id)}"></span>${esc(l.name)}</span><span class="v${v ? '' : ' zero'}">${esc(eur(v))}</span></button>`;
  }).join('');
  const sel = selList && listOf(selList);
  const label = sel ? esc(sel.name) : 'Schulden gesamt';
  const amount = sel ? (per[selList] || 0) : sumOf(open);
  $('app').innerHTML = `<span class="save" id="save"></span>
  <div class="sumbox"><div class="lab">${label}</div><b id="sumAmt"${amount < 0 ? ' class="neg"' : ''}>${esc(eur(amount))}</b></div>
  <div class="cards">${lists}</div>
  <div class="strips"><button class="strip" id="addList">Liste erstellen →</button></div>
  ${sel ? `<div class="strips"><button class="strip light" data-open="${esc(sel.id)}">Öffnen →</button></div>` : ''}`;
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
  $('app').innerHTML = `<span class="save" id="save"></span>
  <div class="lcard"><div class="lhead"><button class="lsel" id="pickList" aria-haspopup="listbox" aria-expanded="false"><span>${esc(l.name)}</span><i aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></i></button>
    <div class="pickDd" id="pickDd" role="listbox" aria-label="Liste wählen" hidden>${state.lists.map(x => {
      const cur = x.id === l.id;
      return `<div class="pk${cur ? ' cur' : ''}"><button class="pick" role="option" aria-selected="${cur}" data-pick="${esc(x.id)}"><span>${esc(x.name)}</span></button><button class="ed" data-ren="${esc(x.id)}" aria-label="${esc(x.name)} bearbeiten"><i aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></i></button></div>`;
    }).join('')}<button class="pickAdd" id="pickAdd">＋ Liste erstellen</button></div>
    <div class="lab">Schuldet mir</div>${(s => `<b class="n${s < 0 ? ' neg' : ''}">${esc(eur(s))}</b>`)(sumOf(mine.filter(i => !i.done)))}</div></div>
  <div class="strips"><button class="strip" id="share">Export →</button></div>
  <div class="strips"><button class="strip light" id="importBtn">Import →</button></div>
  <div class="chips" role="group" aria-label="Ansicht">${[['open',`Offen (${nOpen})`],['done',`Erledigt (${nDone})`]].map(([k,lab]) => `<button data-v="${k}" aria-pressed="${view===k}">${lab}</button>`).join('')}${view === 'done' && nDone ? '<button class="clear" id="clearDone">Leeren</button>' : ''}</div>
  <div class="list">${items.length ? items.map(i => `<div class="row${i.done?' done':''}" data-row="${esc(i.id)}"><button class="rdel" data-swdel="${esc(i.id)}" tabindex="-1">Löschen</button><div class="rc">
    <button class="tick" data-tick="${esc(i.id)}" aria-label="${i.done?'Wieder öffnen':'Als beglichen abhaken'}"><i></i></button>
    <button class="body" data-edit="${esc(i.id)}"><span><span class="who">${i.note ? esc(i.note) : '<em>Unbekannt</em>'}</span><span class="dir">${esc(fmtDate(i.done && i.settled ? i.settled : i.date))}</span></span><span class="amt n${i.amount < 0 ? ' neg' : ''}">${esc(eur(i.amount))}</span></button></div></div>`).join('')
    : `<div class="empty">${view === 'open' ? 'Nichts offen in dieser Liste.' : 'Noch nichts abgehakt.'}</div>`}</div>`;
}

let saveText = '';
function render() {
  (screen === 'list' ? renderList : renderDash)();
  if ($('save')) $('save').textContent = saveText;
  $('tabDash').setAttribute('aria-current', screen === 'dash');
  $('tabList').setAttribute('aria-current', screen === 'list');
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
function openSheet(html, center) { $('shade').classList.toggle('center', !!center); $('sheet').innerHTML = html; $('sheet').scrollTop = 0; $('shade').classList.add('on'); document.body.style.overflow = 'hidden'; const f = $('sheet').querySelector('input'); if (f) f.focus(); }
function closeSheet() { $('shade').classList.remove('on'); document.body.style.overflow = ''; }

// ---- List dropdown (form field): a button opens the options, a hidden select holds the value ----
function listDd(p, sel, up) {
  return `<div class="ddWrap"><span class="ddLab" id="${p}Lab">Liste</span>
    <button type="button" class="ddBtn" id="${p}Btn" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="${p}Lab ${p}Btn"><span id="${p}Name">${esc((listOf(sel) || state.lists[0]).name)}</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
    <div class="ddList${up ? ' up' : ''}" id="${p}Dd" role="listbox" aria-labelledby="${p}Lab" hidden>${state.lists.map(l => `<button type="button" role="option" data-fl="${esc(l.id)}" aria-selected="${l.id === sel}"><span>${esc(l.name)}</span></button>`).join('')}</div>
    <select id="${p}" hidden>${state.lists.map(l => `<option value="${esc(l.id)}"${l.id === sel ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select></div>`;
}
// scope: an element rebuilt with the sheet, so click listeners never pile up.
function bindListDd(p, scope) {
  const dd = $(p + 'Dd'), btn = $(p + 'Btn');
  const show = on => { dd.hidden = !on; btn.setAttribute('aria-expanded', on); };
  btn.onclick = e => { e.stopPropagation(); show(dd.hidden); if (!dd.hidden) (dd.querySelector('[aria-selected=true]') || dd.firstElementChild).focus(); };
  dd.querySelectorAll('[data-fl]').forEach(o => o.onclick = e => {
    e.stopPropagation();
    $(p).value = o.dataset.fl;
    $(p + 'Name').textContent = o.textContent;
    dd.querySelectorAll('[data-fl]').forEach(x => x.setAttribute('aria-selected', x === o));
    show(false); btn.focus();
  });
  scope.addEventListener('click', e => { if (!dd.hidden && !dd.contains(e.target)) show(false); });
  dd.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); show(false); btn.focus(); } });
}

function itemForm(item) {
  const isNew = !item;
  // Preselect: the open list in the list view; on the overview the selected list card, else the last used one.
  const has = id => state.lists.some(l => l.id === id);
  const lastList = screen === 'list' ? state.current : (selList && has(selList) ? selList : has(state.lastList) ? state.lastList : state.current);
  const d = item || {note: '', amount: '', list: lastList};
  openSheet(`<h2>${isNew ? 'Neuer Posten' : 'Posten bearbeiten'}</h2>
  <form class="f" id="ef" autocomplete="off">
    ${state.lists.length > 1 ? listDd('fList', d.list) : ''}
    <label>Betrag (€)<span class="amtWrap"><input id="fAmount" name="amount-${Date.now()}" autocomplete="off" type="text" inputmode="numeric" value="${fmtCents(d.amount === '' ? 0 : Math.round(Math.abs(d.amount) * 100))}"><i aria-hidden="true">€</i></span><span id="fErr" class="err" hidden>Bitte einen Betrag über 0 eingeben (max. 1.000.000 €).</span></label>
    <div class="noteWrap"><label>Wofür (optional)<input id="fNote" maxlength="120" name="note-${Date.now()}" value="${esc(d.note)}" placeholder="Konzertkarten" autocomplete="off" autocorrect="off" spellcheck="false"></label><div id="fSugg" class="sugg" hidden></div></div>
    <div class="acts">${isNew ? '' : '<button type="button" class="btn warn" id="del">Löschen</button>'}<button type="button" class="btn ghost" data-close>Abbrechen</button><button class="btn">${isNew ? 'Hinzufügen' : 'Speichern'}</button></div>
  </form>`);
  if ($('fListBtn')) bindListDd('fList', $('ef'));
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
  const sugg = $('fSugg'); // keep the element: the sheet may be gone when the timer fires
  $('fNote').onblur = () => setTimeout(() => { sugg.hidden = true; }, 150);
  // pointerdown + preventDefault keeps the keyboard open while picking a suggestion.
  $('fSugg').onpointerdown = e => { const b = e.target.closest('[data-sugg]'); if (!b) return; e.preventDefault(); $('fNote').value = b.dataset.sugg; $('fSugg').hidden = true; };
  $('fSugg').onclick = e => { const b = e.target.closest('[data-sugg]'); if (b) { $('fNote').value = b.dataset.sugg; $('fSugg').hidden = true; } };
  $('ef').onsubmit = e => {
    e.preventDefault();
    const amount = centsOf($('fAmount').value) / 100;
    if (!(amount > 0) || amount > MAX_AMOUNT) { $('fErr').hidden = false; $('fAmount').focus(); return; }
    const vals = {note: $('fNote').value.trim(), amount: d.amount < 0 ? -amount : amount, list: $('fList') ? $('fList').value : d.list};
    if (isNew) { state.items.push({id: uid(), done: false, date: today(), ...vals}); state.lastList = vals.list; }
    else Object.assign(state.items.find(x => x.id === d.id), vals);
    closeSheet(); commit();
  };
  const del = $('del');
  if (del) del.onclick = () => { state.items = state.items.filter(x => x.id !== d.id); closeSheet(); commit(); };
}

function listForm(l) {
  const isNew = !l;
  openSheet(`<h2>${isNew ? 'Liste erstellen' : 'Liste bearbeiten'}</h2>
  <form class="f" id="lf"><label>Name<input id="lName" required maxlength="60" value="${esc(l ? l.name : '')}" placeholder="WG" autocomplete="off"></label>
  <div class="acts">${!isNew && state.lists.length > 1 ? '<button type="button" class="btn warn" id="delList">Löschen</button>' : ''}<button type="button" class="btn ghost" data-close>Abbrechen</button><button class="btn">${isNew ? 'Anlegen' : 'Speichern'}</button></div></form>`);
  $('lf').onsubmit = e => {
    e.preventDefault();
    const name = $('lName').value.trim(); if (!name) return;
    // New list: keep the current screen and list.
    if (isNew) { state.lists.push({id: uid(), name}); closeSheet(); commit(); }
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
  // Layout follows DIN 5008 form B (A4, mm grid): open items with income and expense columns and totals, then paid items in grey.
  const byDate = k => (a, b) => (a[k] || '') === (b[k] || '') ? 0 : ((a[k] || '') < (b[k] || '') ? -1 : 1);
  const open = state.items.filter(i => i.list === l.id && !i.done).sort(byDate('date'));
  const paid = state.items.filter(i => i.list === l.id && i.done).sort(byDate('settled'));
  const money = n => n.toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2}) + ' €';
  const W = 595.28, H = 841.89, mm = v => v * 72 / 25.4, top = v => H - mm(v);
  const L = mm(25), R = mm(190), pages = [];
  const INK = '0.08 0.09 0.11 rg', GREY = '0.6 0.63 0.67 rg', MUTE = '0.48 0.5 0.54 rg';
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
  const short = s => s.length > 42 ? s.slice(0, 41) + '…' : s;
  const RED = '0.78 0.23 0.18 rg';
  const section = (title, color, dark) => { room(mm(18)); ops.push(color); text(L, title, 10, true); ops.push(INK); y -= mm(2.5); rule(dark); y -= mm(6); };
  const num = n => Math.abs(n).toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const IN = mm(160); // right edge of the income column; expenses end at R
  const at = (x, s, size, bold) => text(x - pdfWidth(s, size), s, size, bold);
  // Columns: date, description, income (positive amounts), expenses (negative amounts, red).
  const head = () => {
    room(mm(16)); ops.push(MUTE);
    text(L, 'Datum', 9); text(mm(50), 'Beschreibung', 9); at(IN, 'Einnahmen', 9); at(R, 'Ausgaben', 9);
    ops.push(INK); y -= mm(2.5); rule(true); y -= mm(6);
  };
  const row = (date, note, amount, grey) => {
    room(mm(8));
    ops.push(grey ? GREY : INK);
    text(L, date, 10); text(mm(50), short(note || 'Unbekannt'), 10);
    if (amount >= 0) at(IN, num(amount), 10);
    else { ops.push(grey ? GREY : RED); at(R, num(amount), 10); }
    ops.push(INK); y -= mm(7);
  };
  newPage();
  y = top(62);
  ops.push(MUTE); text(mm(125), 'Datum', 9); ops.push(INK);
  text(mm(185) - pdfWidth(fmtDate(today()), 9), fmtDate(today()), 9);
  y = top(103.4);
  head();
  open.forEach(i => row(fmtDate(i.date), i.note, i.amount));
  const inc = sumOf(open.filter(i => i.amount > 0)), exp = sumOf(open.filter(i => i.amount < 0)), total = r2(inc + exp);
  room(mm(18)); y += mm(4.5); rule(false); y -= mm(6);
  text(mm(50), 'Summen', 10); at(IN, num(inc), 10);
  ops.push(RED); at(R, num(exp), 10); ops.push(INK);
  y -= mm(3.5); rule(true); y -= mm(6);
  text(mm(50), 'Gesamt', 10, true);
  if (total < 0) ops.push(RED);
  right(money(total), 10, true); ops.push(INK);
  if (paid.length) {
    y -= mm(14);
    section('Bezahlt', MUTE, false);
    paid.forEach(i => row(i.settled ? fmtDate(i.settled) : '', i.note, i.amount, true));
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
  openSheet(`<h2>Export</h2>
  <div class="opts">
    <button class="opt" id="exXlsx"><span>Excel</span></button>
    <button class="opt" id="exPdf"><span>PDF</span></button>
    <button class="opt" id="exCsv"><span>CSV</span></button>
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
  <div class="acts"><button class="btn ghost" data-close>Abbrechen</button><button class="btn danger" id="clearOk">Leeren</button></div>`, true);
  $('clearOk').onclick = () => { state.items = state.items.filter(i => !(i.list === state.current && i.done)); closeSheet(); commit(); };
}

// Opens or closes the list dropdown in the list view.
function setPick(on) {
  const dd = $('pickDd'), btn = $('pickList');
  if (!dd) return;
  dd.hidden = !on; btn.setAttribute('aria-expanded', on);
  // Never run past the bottom of the screen; the list scrolls instead.
  if (on) dd.style.maxHeight = Math.max(160, innerHeight - dd.getBoundingClientRect().top - 16) + 'px';
  if (on) (dd.querySelector('[aria-selected=true]') || dd.querySelector('button')).focus();
}

// ---- Events (delegated, since views re-render) ----
$('app').onclick = e => {
  const t = e.target;
  const seg = t.closest('[data-seg]');
  if (seg) { selList = selList === seg.dataset.seg ? null : seg.dataset.seg; render(); return; }
  const open = t.closest('[data-open]');
  if (open) { state.current = open.dataset.open; screen = 'list'; view = 'open'; render(); window.scrollTo(0, 0); return; }
  if (t.closest('#addList')) return listForm(null);
  // List dropdown on the summary card: choose, edit or create a list.
  const dd = $('pickDd');
  if (t.closest('#pickList')) { setPick(dd.hidden); return; }
  const pick = t.closest('[data-pick]');
  if (pick) { state.current = pick.dataset.pick; view = 'open'; commit(); window.scrollTo(0, 0); return; }
  const ren = t.closest('[data-ren]');
  if (ren) { setPick(false); return listForm(listOf(ren.dataset.ren)); }
  if (t.closest('#pickAdd')) { setPick(false); return listForm(null); }
  if (dd && !dd.hidden) { setPick(false); return; } // a tap elsewhere just closes it
  if (t.closest('#share')) return exportSheet();
  if (t.closest('#importBtn')) return $('impFile').click();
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
    // Show the tick on the row for a moment before it moves to the other tab, so the tap is visibly confirmed.
    const row = tick.closest('.row');
    if (row) { row.classList.toggle('done', i.done); row.style.pointerEvents = 'none'; }
    persist();
    setTimeout(render, 450);
    return;
  }
  const ed = t.closest('[data-edit]');
  if (ed) itemForm(state.items.find(x => x.id === ed.dataset.edit));
};
$('add').onclick = () => itemForm(null);

// ---- Light/dark mode: follows the iPhone until the button is tapped; the choice is remembered on this device ----
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
let themeMode = 'auto';
try { themeMode = localStorage.getItem('quitt-theme') || 'auto'; } catch (e) {}
const isDark = () => themeMode === 'dark' || (themeMode !== 'light' && darkQuery.matches);
function applyTheme() {
  if (!['auto', 'light', 'dark'].includes(themeMode)) themeMode = 'auto';
  const root = document.documentElement;
  if (themeMode === 'auto') delete root.dataset.theme; else root.dataset.theme = themeMode;
  document.querySelectorAll('meta[name=theme-color]').forEach(m => { m.content = isDark() ? '#151514' : '#ffffff'; });
  $('modeBtn').dataset.icon = isDark() ? 'moon' : 'sun';
}
$('modeBtn').onclick = () => {
  themeMode = isDark() ? 'light' : 'dark';
  try { localStorage.setItem('quitt-theme', themeMode); } catch (e) {}
  applyTheme();
};
darkQuery.addEventListener('change', applyTheme);
applyTheme();

// ---- Import: Excel (.xlsx) or CSV with the columns date, description, amount ----
const IMPORT_MAX_BYTES = 5e6, IMPORT_MAX_ROWS = 5000;
async function inflateRaw(data, limit) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = [];
  let n = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    n += value.length;
    if (n > limit) { reader.cancel(); throw new Error('too large'); } // guards against zip bombs
    parts.push(value);
  }
  return joinBytes(parts);
}
// Reads the central directory; returns name -> () => Promise<bytes>.
function zipEntries(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('no zip');
  const dec = new TextDecoder(), out = new Map();
  let p = dv.getUint32(end + 16, true);
  for (let k = 0, count = dv.getUint16(end + 10, true); k < count && k < 2000; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('bad zip');
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nl));
    const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
    const raw = b.subarray(start, start + size);
    out.set(name, () => method === 0 ? Promise.resolve(raw) : method === 8 ? inflateRaw(raw, 50e6) : Promise.reject(new Error('zip method')));
    p += 46 + nl + xl + cl;
  }
  return out;
}
// First worksheet as rows of cell values (strings or numbers).
async function xlsxRows(b) {
  const files = zipEntries(b);
  const xml = async name => files.has(name) ? new DOMParser().parseFromString(new TextDecoder().decode(await files.get(name)()), 'application/xml') : null;
  const tags = (node, tag) => [...node.getElementsByTagNameNS('*', tag)];
  const sheet = [...files.keys()].filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, c) => parseInt(a.slice(19)) - parseInt(c.slice(19)))[0];
  if (!sheet) throw new Error('no sheet');
  const ss = await xml('xl/sharedStrings.xml');
  const shared = ss ? tags(ss, 'si').map(si => tags(si, 't').map(t => t.textContent).join('')) : [];
  const doc = await xml(sheet);
  return tags(doc, 'row').slice(0, IMPORT_MAX_ROWS + 1).map(row => {
    const cells = [];
    for (const c of tags(row, 'c')) {
      const col = [...(c.getAttribute('r') || '').replace(/\d/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      if (col < 0 || col > 50) continue;
      const t = c.getAttribute('t'), v = tags(c, 'v')[0]?.textContent ?? '';
      cells[col] = t === 's' ? (shared[+v] ?? '') : t === 'inlineStr' ? tags(c, 't').map(x => x.textContent).join('') : (t === 'str' || t === 'b' || t === 'e') ? v : (v === '' ? '' : Number(v));
    }
    return cells;
  });
}
function decodeText(b) {
  try { return new TextDecoder('utf-8', {fatal: true}).decode(b); } catch (e) { return new TextDecoder('windows-1252').decode(b); }
}
function csvRows(text) {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0];
  const delim = [';', '\t', ','].map(d => [d, first.split(d).length]).sort((a, c) => c[1] - a[1])[0][0];
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length && rows.length <= IMPORT_MAX_ROWS; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
// "1.234,56", "12,5", "12.50", "18 €", "-12,50" or a number -> amount; 0 if invalid.
// Negative amounts keep their sign and are netted against the rest of the list.
function moneyOf(v) {
  let n, neg = false;
  if (typeof v === 'number') { n = Math.abs(v); neg = v < 0; }
  else {
    neg = /[-−]/.test(String(v ?? ''));
    let s = String(v ?? '').replace(/[^\d,.]/g, '');
    if (!s) return 0;
    if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (s.includes(',')) s = (s.match(/,/g).length > 1 ? s.replace(/,/g, '') : s.replace(',', '.'));
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    n = Number(s);
  }
  n = r2(n);
  return Number.isFinite(n) && n > 0 && n <= MAX_AMOUNT ? (neg ? -n : n) : 0;
}
// "01.12.2026", "1.12.26", "2026-12-01" or an Excel serial -> "2026-12-01"; empty -> today; invalid -> null.
function dateOf(v) {
  const p = n => String(n).padStart(2, '0');
  let y, m, d;
  if (typeof v === 'number') {
    if (v < 20000 || v > 80000) return null;
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5);
    y = dt.getUTCFullYear(); m = dt.getUTCMonth() + 1; d = dt.getUTCDate();
  } else {
    const s = String(v ?? '').trim();
    if (!s) return today();
    let x;
    if ((x = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{2}|\d{4})$/))) { d = +x[1]; m = +x[2]; y = +x[3] < 100 ? 2000 + +x[3] : +x[3]; }
    else if ((x = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) { y = +x[1]; m = +x[2]; d = +x[3]; }
    else return null;
  }
  const t = new Date(Date.UTC(y, m - 1, d));
  if (y < 1990 || y > 2100 || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return `${y}-${p(m)}-${p(d)}`;
}
// Columns by header name if there is one (also reads Quitt's own export), else A = date, B = description, C = amount.
function importRows(rows) {
  const norm = v => String(v ?? '').trim().toLowerCase();
  const head = (rows[0] || []).map(norm);
  const find = re => head.findIndex(h => re.test(h));
  let cols = {date: 0, note: 1, amount: 2, status: -1, settled: -1}, start = 0;
  if (find(/^(betrag|amount|summe)/) >= 0) {
    cols = {date: find(/^(datum|date|erstellt)/), note: find(/^(beschreibung|wofür|wofur|zweck|text|description)/), amount: find(/^(betrag|amount|summe)/), status: find(/^status$/), settled: find(/^beglichen/)};
    start = 1;
  }
  const out = [], skipped = [];
  for (let k = start; k < rows.length && out.length < IMPORT_MAX_ROWS; k++) {
    const r = rows[k] || [];
    const cell = i => (i >= 0 ? r[i] : '');
    if (!r.some(v => norm(v) !== '')) continue;
    let note = String(cell(cols.note) ?? '').trim();
    if (/^(offen )?gesamt$/i.test(note) && norm(cell(cols.date)) === '') continue; // total line of Quitt's own export
    if (note === 'Unbekannt') note = '';
    const amount = moneyOf(cell(cols.amount)), date = dateOf(cell(cols.date));
    if (!amount || !date) { skipped.push({row: k + 1, date: String(cell(cols.date) ?? '').trim(), note, amount: String(cell(cols.amount) ?? '').trim()}); continue; }
    const done = norm(cell(cols.status)) === 'erledigt';
    out.push({date, note: note.slice(0, 120), amount, done, settled: done ? (dateOf(cell(cols.settled)) || date) : undefined});
  }
  return {out, skipped};
}
function skippedHtml(skipped) {
  if (!skipped.length) return '';
  return `<p class="note">${skipped.length === 1 ? '1 Zeile' : skipped.length + ' Zeilen'} nicht importiert, kein gültiger Betrag oder Datum:</p>
  <div class="impList">${skipped.map(x => `<div class="impRow"><span class="dt">Zeile ${x.row}</span><span class="nt${x.note ? '' : ' unk'}">${esc(x.note || 'Unbekannt')}${x.date ? ' · ' + esc(x.date) : ''}</span><span class="n">${esc(x.amount || '–')}</span></div>`).join('')}</div>`;
}
function importSheet(res) {
  if (!res.out.length) {
    openSheet(`<h2>Nichts zu importieren</h2><p class="note">In der Datei wurden keine gültigen Posten gefunden.</p>${skippedHtml(res.skipped)}
    <div class="acts"><button class="btn" data-close>OK</button></div>`, true);
    return;
  }
  openSheet(`<div id="impBox"><h2>Vorschau</h2>
  <div class="impList">${res.out.map(i => `<div class="impRow${i.done ? ' done' : ''}"><span class="dt">${esc(fmtDate(i.date))}</span><span class="nt${i.note ? '' : ' unk'}">${esc(i.note || 'Unbekannt')}</span><span class="n${i.amount < 0 ? ' neg' : ''}">${esc(eur(i.amount))}</span></div>`).join('')}</div>
  <div class="f" style="margin-top:14px">${listDd('iList', state.current, true)}</div>
  <div class="acts" style="margin-top:14px"><button class="btn ghost" data-close>Abbrechen</button><button class="btn" id="impOk">Importieren</button></div></div>`);
  bindListDd('iList', $('impBox'));
  $('impOk').onclick = () => {
    const list = $('iList').value;
    let added = 0;
    for (const i of res.out) {
      const it = {id: uid(), done: i.done, date: i.date, note: i.note, amount: i.amount, list};
      if (i.done) it.settled = i.settled;
      state.items.push(it); added++;
    }
    state.current = list; state.lastList = list; screen = 'list'; view = 'open';
    commit();
    openSheet(`<h2>${added === 1 ? '1 Posten' : added + ' Posten'} importiert</h2>${skippedHtml(res.skipped)}
    <div class="acts"><button class="btn" data-close>OK</button></div>`, true);
  };
}
$('impFile').onchange = async () => {
  const f = $('impFile').files[0];
  $('impFile').value = '';
  if (!f) return;
  try {
    if (f.size > IMPORT_MAX_BYTES) throw new Error('too large');
    const b = new Uint8Array(await f.arrayBuffer());
    const rows = b[0] === 0x50 && b[1] === 0x4b ? await xlsxRows(b) : csvRows(decodeText(b));
    importSheet(importRows(rows));
  } catch (e) {
    openSheet(`<h2>Import fehlgeschlagen</h2><p class="note">Die Datei konnte nicht gelesen werden. Möglich sind Excel (.xlsx) und CSV bis 5 MB.</p>
    <div class="acts"><button class="btn" data-close>OK</button></div>`, true);
  }
};
$('tabDash').onclick = () => { screen = 'dash'; render(); window.scrollTo(0, 0); };
$('tabList').onclick = () => { screen = 'list'; view = 'open'; render(); window.scrollTo(0, 0); };
$('shade').onclick = e => { if (e.target === $('shade') || e.target.closest('[data-close]')) closeSheet(); };
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeSheet(); setPick(false); } });

render();
load();
// iOS ignores user-scalable=no: block pinch zoom explicitly (double-tap zoom is off via touch-action).
['gesturestart', 'gesturechange', 'gestureend'].forEach(t => document.addEventListener(t, e => e.preventDefault(), {passive: false}));
// Installable app (PWA): cache the app shell for instant start.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
