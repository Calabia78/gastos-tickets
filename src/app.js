'use strict';
/* Gastos: escanear tickets de trabajo y generar la hoja mensual para administración.
 * Todo se guarda solo en este móvil (IndexedDB). No hay servidor. */

const APP_VERSION = '0.1.0';
const REPO = 'Calabia78/gastos-tickets';
const R = window.Reports, TP = window.TicketParser;
const CATS = R.CATS, CAT = R.CAT;

/* ---------- Puente nativo (solo en la APK) ---------- */
const CAP = window.Capacitor;
const NATIVE = !!(CAP && typeof CAP.isNativePlatform === 'function' && CAP.isNativePlatform());
// Sin empaquetador, el puente de Capacitor ofrece nativePromise: llamamos a los plugins con él.
function nativePlugin(name) {
  return new Proxy({}, { get: (t, m) => (typeof m !== 'string' || m === 'then') ? undefined : (a => CAP.nativePromise(name, m, a || {})) });
}
const HAS_BRIDGE = NATIVE && typeof CAP.nativePromise === 'function';
const DS = HAS_BRIDGE ? nativePlugin('DocumentScanner') : null;
const OCR = HAS_BRIDGE ? nativePlugin('TextRecognition') : null;
const FS = HAS_BRIDGE ? nativePlugin('Filesystem') : null;
const SH = HAS_BRIDGE ? nativePlugin('Share') : null;
const GN = HAS_BRIDGE ? nativePlugin('GastosNative') : null;

/* ---------- Utilidades ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r2 = v => Math.round(v * 100) / 100;
const eur = R.eur;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const pad = n => String(n).padStart(2, '0');
function todayIso() { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
const thisMonth = () => todayIso().slice(0, 7);
function addMonth(ym, n) { let [y, m] = ym.split('-').map(Number); m += n; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } return y + '-' + pad(m); }
function dObj(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); }
function dayLabel(iso) {
  const t = todayIso(); if (iso === t) return 'Hoy';
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (iso === y.getFullYear() + '-' + pad(y.getMonth() + 1) + '-' + pad(y.getDate())) return 'Ayer';
  const d = dObj(iso); return R.DIAS[d.getDay()] + ' ' + d.getDate();
}
function shortDate(iso) { const d = dObj(iso); return d.getDate() + ' ' + R.MESES[d.getMonth()].slice(0, 3); }
function parseAmount(s) {
  s = String(s || '').trim().replace(/\s|€/g, '');
  if (!s) return NaN;
  if (/,/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const v = parseFloat(s);
  return isFinite(v) ? r2(v) : NaN;
}
const fmtIn = v => (v == null || !isFinite(v)) ? '' : v.toFixed(2).replace('.', ',');
const plural = (n, a, b) => n + ' ' + (n === 1 ? a : b);
function initials(n) { return String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase(); }

let toastT;
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2800); }
function busy(t) { const b = $('#busy'); if (t) { $('#busy-text').textContent = t; b.hidden = false; } else b.hidden = true; }

const SVG = (p, w, sw) => '<svg viewBox="0 0 24 24" width="' + (w || 22) + '" height="' + (w || 22) + '" fill="none" stroke="currentColor" stroke-width="' + (sw || 1.9) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
const IC = {
  comidas: '<path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10"/><path d="M17 21V3c-1.8 0-3 2.2-3 5.5S15.2 13 17 13"/>',
  parking: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M10 16.5v-9h3.2a2.6 2.6 0 0 1 0 5.2H10"/>',
  peajes: '<path d="M8.5 3 5 21M15.5 3 19 21M12 4.5v2M12 10.5v2.5M12 17.5v2"/>',
  gasoil: '<path d="M4.5 21V5.5a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2V21M3 21h12M4.5 10.5h9"/><path d="M13.5 8h1.8a2 2 0 0 1 2 2v5.5a1.6 1.6 0 0 0 3.2 0V8.8L17.8 6"/>',
  hotel: '<path d="M3 19V6M3 15h18v4M21 15v-2.5a3 3 0 0 0-3-3h-7V15"/><circle cx="7" cy="11.5" r="2"/>',
  varios: '<path d="M20.2 12.6 12.6 20.2a1.4 1.4 0 0 1-2 0L3 12.6V3h9.6l7.6 7.6a1.4 1.4 0 0 1 0 2Z"/><circle cx="7.6" cy="7.6" r="1.4"/>',
  scan: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M7 12h10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  left: '<path d="M14.5 6 8.5 12l6 6"/>', right: '<path d="M9.5 6l6 6-6 6"/>',
  receipt: '<path d="M6 3h12v18l-2-1.3-2 1.3-2-1.3-2 1.3-2-1.3L6 21Z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19.5c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6"/><path d="M15.5 5.2a3 3 0 0 1 0 5.6M17.5 14.9c1.6.6 2.7 2 3 4.6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 12a2 2 0 0 0 2 1.8h7a2 2 0 0 0 2-1.8l1-12M9 7V4.5h6V7"/>',
  zoom: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2M11 8.5v5M8.5 11h5"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  send: '<path d="M21 3 10.5 13.5M21 3l-6.5 18-4-7.5L3 9.5Z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  camera: '<path d="M4 8.5a2 2 0 0 1 2-2h1.8l1.4-2h5.6l1.4 2H18a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z"/><circle cx="12" cy="12.5" r="3.4"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>',
};
function catIcon(k, size) {
  const c = CAT[k] || CAT.varios;
  return '<span class="cat-ic" style="background:color-mix(in srgb,' + c.color + ' 13%,#fff);color:' + c.color + '">' + SVG(IC[c.k], size || 21) + '</span>';
}

/* ---------- Ajustes ---------- */
const KEY_CFG = 'gastos:cfg:v1';
let cfg = { name: '', company: '', boss: false, sent: {} };
try { cfg = Object.assign(cfg, JSON.parse(localStorage.getItem(KEY_CFG) || '{}')); } catch (e) { }
function saveCfg() { try { localStorage.setItem(KEY_CFG, JSON.stringify(cfg)); } catch (e) { } }

/* ---------- Base de datos local ---------- */
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const rq = indexedDB.open('gastos', 1);
      rq.onupgradeneeded = () => {
        const db = rq.result;
        const t = db.createObjectStore('tickets', { keyPath: 'id' });
        t.createIndex('month', 'month');
        db.createObjectStore('photos');
        db.createObjectStore('thumbs');
        const tm = db.createObjectStore('team', { keyPath: 'id' });
        tm.createIndex('month', 'month');
      };
      rq.onsuccess = () => { DB.db = rq.result; res(); };
      rq.onerror = () => rej(rq.error);
    });
  },
  req(store, mode, fn) {
    return new Promise((res, rej) => {
      const tx = DB.db.transaction(store, mode);
      const r = fn(tx.objectStore(store));
      tx.oncomplete = () => res(r && 'result' in r ? r.result : undefined);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error || new Error('Operación cancelada'));
    });
  },
  get: (s, k) => DB.req(s, 'readonly', o => o.get(k)),
  put: (s, v, k) => DB.req(s, 'readwrite', o => k === undefined ? o.put(v) : o.put(v, k)),
  del: (s, k) => DB.req(s, 'readwrite', o => o.delete(k)),
  byMonth: (s, m) => DB.req(s, 'readonly', o => o.index('month').getAll(m)),
  all: s => DB.req(s, 'readonly', o => o.getAll()),
  keys: s => DB.req(s, 'readonly', o => o.getAllKeys()),
};

/* ---------- Estado y navegación ---------- */
const state = {
  view: 'home', month: thisMonth(), tickets: [], team: [], draft: null, viewer: null,
  upd: null, shared: null, techView: null, storage: null,
};
const thumbUrls = new Map();
function freeThumbs() { thumbUrls.forEach(u => URL.revokeObjectURL(u)); thumbUrls.clear(); }

async function loadMonth() {
  state.tickets = R.sortTickets(await DB.byMonth('tickets', state.month));
  freeThumbs();
  await Promise.all(state.tickets.filter(t => t.pages).map(async t => {
    const b = await DB.get('thumbs', t.id);
    if (b) thumbUrls.set(t.id, URL.createObjectURL(b));
  }));
  if (cfg.boss) state.team = (await DB.byMonth('team', state.month)).sort((a, b) => a.name.localeCompare(b.name));
}

const TABS = ['home', 'report', 'team', 'settings'];
function go(view, opts) {
  opts = opts || {};
  const cur = state.view;
  // Volver a «Gastos» desde otra pestaña = atrás (así el historial no crece)
  if (view === 'home' && TABS.includes(cur) && cur !== 'home' && !opts.replace) { history.back(); return; }
  state.view = view;
  const st = { v: view };
  if (opts.replace || (TABS.includes(view) && TABS.includes(cur) && cur !== 'home')) history.replaceState(st, '');
  else history.pushState(st, '');
  window.scrollTo(0, 0);
  render();
}
window.addEventListener('popstate', e => {
  // El botón «atrás» de Android vuelve aquí
  if (state.viewer) { state.viewer = null; render(); return; }
  const v = (e.state && e.state.v) || 'home';
  if (state.view === 'review') cleanupDraft();
  state.view = v === 'review' && !state.draft ? 'home' : v;
  if (state.view === 'teamtech' && !state.techView) state.view = 'team';
  render();
});
function back() { history.back(); }

/* ---------- Pintado ---------- */
function render() {
  const app = $('#app');
  let h = '';
  switch (state.view) {
    case 'welcome': h = vWelcome(); break;
    case 'review': h = vReview(); break;
    case 'report': h = vReport(); break;
    case 'team': h = vTeam(); break;
    case 'teamtech': h = vTeamTech(); break;
    case 'settings': h = vSettings(); break;
    default: h = vHome();
  }
  if (state.viewer) h += vViewer();
  app.innerHTML = h;
  if (state.view === 'review') bindReview();
}

function nav() {
  const items = [['home', 'Gastos', IC.receipt], ['report', 'Informe', IC.file]];
  if (cfg.boss) items.push(['team', 'Equipo', IC.users]);
  items.push(['settings', 'Ajustes', IC.gear]);
  return '<nav class="nav"><div class="nav-in">' + items.map(i => '<button data-act="tab" data-v="' + i[0] + '" class="' + (state.view === i[0] || (i[0] === 'team' && state.view === 'teamtech') ? 'on' : '') + '">' + SVG(i[2], 23) + i[1] + (i[0] === 'settings' && state.upd && state.upd.newer ? '<span class="dot"></span>' : '') + '</button>').join('') + '</div></nav>';
}
function monthSw() {
  const next = addMonth(state.month, 1);
  return '<div class="month-sw"><button data-act="month" data-d="-1" aria-label="Mes anterior">' + SVG(IC.left, 24) + '</button><span class="lbl">' + esc(R.monthLabel(state.month)) + '</span><button data-act="month" data-d="1" aria-label="Mes siguiente"' + (next > thisMonth() ? ' disabled' : '') + '>' + SVG(IC.right, 24) + '</button></div>';
}
function topBar(title, opts) {
  opts = opts || {};
  return '<header class="top">' + (opts.back ? '<button class="back" data-act="back" aria-label="Volver">' + SVG(IC.back, 24) + '</button>' : '') + '<h1>' + esc(title) + '</h1>' + (opts.right || '') + '</header>';
}
function summaryBar(tt) {
  if (!tt.sum) return '';
  return '<div class="stack">' + CATS.filter(c => tt.by[c.k].sum).map(c => '<span style="width:' + (tt.by[c.k].sum / tt.sum * 100).toFixed(2) + '%;background:' + c.color + '"></span>').join('') + '</div>'
    + '<div class="legend">' + CATS.filter(c => tt.by[c.k].n).map(c => '<div><i style="background:' + c.color + '"></i><em>' + c.label + '</em><b class="num">' + eur(tt.by[c.k].sum) + '</b></div>').join('') + '</div>';
}

/* ----- Inicio: gastos del mes ----- */
function vHome() {
  const tt = R.totals(state.tickets);
  let h = topBar(cfg.name ? 'Gastos de ' + cfg.name.split(' ')[0] : 'Gastos') + monthSw() + '<main>';
  if (state.upd && state.upd.newer) h += '<div class="banner ok" style="margin-top:0;margin-bottom:.9rem"><span class="grow"><b>Hay una versión nueva</b> de la app.</span><button class="mini" data-act="tab" data-v="settings">Ver</button></div>';
  if (!state.tickets.length) {
    h += '<div class="empty"><div class="ill">' + SVG(IC.receipt, 40, 1.7) + '</div><h3>' + (state.month === thisMonth() ? 'Aún no hay tickets este mes' : 'Sin tickets en ' + esc(R.monthLabel(state.month).toLowerCase())) + '</h3><p>Pulsa <b>Escanear ticket</b> justo después de pagar: la app lee el importe y la fecha por ti.</p></div>';
  } else {
    h += '<section class="card hero"><div class="k">Total del mes</div><div class="big num">' + eur(tt.sum) + '</div><div class="sub">' + plural(tt.n, 'ticket', 'tickets') + ' · ' + plural(tt.days, 'día', 'días') + '</div>' + summaryBar(tt) + '</section>';
    const sent = cfg.sent[state.month];
    if (sent) h += '<div class="banner ok">' + SVG(IC.check, 20) + '<span class="grow">Informe enviado el ' + esc(shortDate(sent)) + '</span><button class="mini" data-act="tab" data-v="report">Ver</button></div>';
    else if (state.month < thisMonth()) h += '<div class="banner warn"><span class="grow">Este mes aún no lo has enviado a administración.</span><button class="mini" data-act="tab" data-v="report">Preparar</button></div>';
    const days = [];
    state.tickets.slice().reverse().forEach(t => { const d = days[days.length - 1]; if (d && d.date === t.date) d.items.push(t); else days.push({ date: t.date, items: [t] }); });
    h += days.map(d => '<div class="day"><div class="day-h"><span>' + esc(dayLabel(d.date)) + '</span><span class="num">' + eur(d.items.reduce((a, t) => a + t.amount, 0)) + '</span></div><div class="list">'
      + d.items.map(t => '<button class="row" data-act="edit" data-id="' + t.id + '">' + catIcon(t.category) + '<div class="mid"><div class="t1">' + esc(t.merchant || (CAT[t.category] || CAT.varios).label) + '</div><div class="t2">' + esc([(CAT[t.category] || CAT.varios).label, t.note].filter(Boolean).join(' · ')) + '</div></div><span class="amt num">' + eur(t.amount) + '</span>'
        + (thumbUrls.has(t.id) ? '<img class="thumb" alt="" src="' + thumbUrls.get(t.id) + '">' : '') + '</button>').join('') + '</div></div>').join('');
  }
  h += '</main><div class="fab-bar"><button class="fab" data-act="scan">' + SVG(IC.scan, 24, 2.1) + 'Escanear ticket</button><button class="fab sec" data-act="manual" aria-label="Añadir gasto a mano">' + SVG(IC.plus, 26, 2.2) + '</button></div>' + nav();
  return h;
}

/* ----- Revisar / editar ticket ----- */
function vReview() {
  const d = state.draft;
  if (!d) return vHome();
  const pages = d.pageUrls || [];
  let h = topBar(d.id ? 'Editar ticket' : 'Nuevo ticket', { back: true, right: d.id ? '<button class="icon-btn" data-act="del-ticket" aria-label="Borrar ticket" style="color:var(--danger)">' + SVG(IC.trash, 22) + '</button>' : '' }) + '<main style="padding-bottom:6.5rem">';
  h += '<div class="photo-box">' + (pages.length ? '<img src="' + pages[0] + '" alt="Foto del ticket" data-act="zoom"><button class="zoom" data-act="zoom" aria-label="Ampliar">' + SVG(IC.zoom, 20) + '</button>' + (pages.length > 1 ? '<span class="pages">' + pages.length + ' páginas</span>' : '') : '<div class="nophoto">' + SVG(IC.camera, 30, 1.6) + '<div style="margin-top:.4rem">Gasto sin foto del ticket</div></div>') + '</div>';
  h += '<div style="display:flex;justify-content:center;margin-top:.6rem"><button class="link small" data-act="rescan">' + (pages.length ? 'Volver a escanear' : 'Escanear el ticket') + '</button></div>';
  if (d.msg) h += '<div class="msg ' + d.msg.k + '">' + esc(d.msg.t) + '</div>';
  h += '<div class="field"><label for="f-amount">Importe</label><div class="amount-in"><input id="f-amount" class="input num" inputmode="decimal" autocomplete="off" placeholder="0,00" value="' + esc(fmtIn(d.amount)) + '"><span class="eur">€</span></div>';
  const others = (d.candidates || []).filter(v => v !== d.amount).slice(0, 5);
  if (others.length) h += '<div class="hint">Otros importes del ticket:</div><div class="chips">' + others.map(v => '<button class="chip num" data-act="pick-amount" data-v="' + v + '">' + eur(v) + '</button>').join('') + '</div>';
  h += '</div>';
  h += '<div class="field"><label for="f-date">Fecha</label><input id="f-date" type="date" class="input" max="' + todayIso() + '" value="' + esc(d.date) + '">' + (d.dateGuessed ? '<div class="hint">No he encontrado la fecha en el ticket: he puesto la de hoy.</div>' : '') + '</div>';
  h += '<div class="field"><span class="lbl">Concepto</span><div class="cats">' + CATS.map(c => '<button class="cat' + (d.category === c.k ? ' on' : '') + '" style="--cc:' + c.color + '" data-act="cat" data-k="' + c.k + '">' + catIcon(c.k, 20) + c.label + '</button>').join('') + '</div></div>';
  h += '<div class="field"><label for="f-merchant">Comercio</label><input id="f-merchant" class="input" autocomplete="off" placeholder="Ej.: Repsol, Hotel Ibis…" value="' + esc(d.merchant || '') + '"></div>';
  h += '<div class="field"><label for="f-note">Comentario <span class="muted">(opcional)</span></label><textarea id="f-note" class="input" placeholder="Ej.: obra de Durango, comida con el cliente…">' + esc(d.note || '') + '</textarea><div class="hint">Sale en la columna COMENTARIOS de la hoja.</div></div>';
  if (d.ocrText) h += '<details class="ocr"><summary>Texto leído del ticket</summary><pre>' + esc(d.ocrText) + '</pre></details>';
  h += '</main><div class="fab-bar" style="bottom:16px"><button class="fab" style="flex:1;max-width:600px;justify-content:center" data-act="save">' + SVG(IC.check, 22, 2.3) + 'Guardar</button></div>';
  return h;
}
function bindReview() {
  const d = state.draft;
  const f = id => document.getElementById(id);
  f('f-amount').addEventListener('input', e => { d.amount = parseAmount(e.target.value); });
  f('f-date').addEventListener('change', e => { d.date = e.target.value; d.dateGuessed = false; });
  f('f-merchant').addEventListener('input', e => { d.merchant = e.target.value; });
  f('f-note').addEventListener('input', e => { d.note = e.target.value; });
}

/* ----- Informe del mes ----- */
function vReport() {
  const tt = R.totals(state.tickets);
  let h = topBar('Informe para administración') + monthSw() + '<main>';
  if (!state.tickets.length) {
    return h + '<div class="empty"><div class="ill">' + SVG(IC.file, 40, 1.7) + '</div><h3>Nada que enviar</h3><p>No hay tickets en ' + esc(R.monthLabel(state.month).toLowerCase()) + '.</p></div></main>' + nav();
  }
  h += '<section class="card"><table class="rep-table">' + CATS.filter(c => tt.by[c.k].n).map(c => '<tr><td><span class="cn"><i style="background:' + c.color + '"></i>' + c.label + ' <span class="muted">· ' + tt.by[c.k].n + '</span></span></td><td class="num">' + eur(tt.by[c.k].sum) + '</td></tr>').join('')
    + '<tr class="tot"><td>Total · ' + plural(tt.n, 'ticket', 'tickets') + '</td><td class="num">' + eur(tt.sum) + '</td></tr></table></section>';
  if (!cfg.name) h += '<div class="msg warn">Pon tu nombre en <button class="link" data-act="tab" data-v="settings">Ajustes</button> para que salga en el informe.</div>';
  const base = R.fileBase(cfg.name, state.month);
  const missing = state.tickets.filter(t => !t.pages).length;
  h += '<section class="section"><div class="section-h">Se envían dos archivos</div><div class="card">'
    + '<div class="file-pill" style="margin-top:0"><span class="ext" style="background:#C2412D">PDF</span><div class="mid"><div class="t1">' + esc(base) + '.pdf</div><div class="t2">Resumen, detalle y fotos de los tickets' + (missing ? ' (' + missing + ' sin foto)' : '') + '</div></div></div>'
    + '<div class="file-pill"><span class="ext" style="background:#1D7044">XLS</span><div class="mid"><div class="t1">' + esc(base) + '.xlsx</div><div class="t2">La plantilla de siempre, ya rellenada</div></div></div>'
    + '<button class="btn primary block" style="margin-top:1rem" data-act="share" data-w="both">' + SVG(IC.send, 20, 2.1) + 'Enviar PDF y Excel</button>'
    + '<div class="btn-row"><button class="btn" data-act="share" data-w="pdf">Solo PDF</button><button class="btn" data-act="share" data-w="xlsx">Solo Excel</button></div>'
    + '<p class="hint" style="margin-top:.8rem">Se abre el menú de compartir: elige WhatsApp, Gmail o Outlook. Kilómetros, itinerarios, dietas y manutención quedan en blanco en la plantilla.</p></div></section>';
  const sent = cfg.sent[state.month];
  if (sent) h += '<div class="banner ok">' + SVG(IC.check, 20) + '<span class="grow">Marcado como enviado el ' + esc(shortDate(sent)) + '</span><button class="mini" data-act="unsent">Desmarcar</button></div>';
  else if (state.shared === state.month) h += '<div class="banner warn"><span class="grow">¿Ya lo has enviado a administración?</span><button class="mini" data-act="mark-sent">Sí, marcar</button></div>';
  else h += '<div style="text-align:center;margin-top:1rem"><button class="link small" data-act="mark-sent">Marcar este mes como enviado</button></div>';
  return h + '</main>' + nav();
}

/* ----- Equipo (responsable) ----- */
function teamTechs() {
  const list = state.team.map(t => ({ name: t.name, tickets: t.tickets, id: t.id, importedAt: t.importedAt }));
  if (state.tickets.length) list.unshift({ name: cfg.name || 'Yo', tickets: state.tickets.map(t => ({ date: t.date, amount: t.amount, category: t.category, merchant: t.merchant, cif: t.cif, note: t.note })), own: true });
  return list;
}
function vTeam() {
  const techs = teamTechs();
  let h = topBar('Equipo') + monthSw() + '<main>';
  h += '<button class="btn primary block" data-act="import">' + SVG(IC.upload, 20, 2.1) + 'Añadir el Excel de un técnico</button>';
  if (!techs.length) {
    h += '<div class="empty"><div class="ill">' + SVG(IC.users, 40, 1.7) + '</div><h3>Todavía no hay informes</h3><p>Cuando un técnico te mande su Excel del mes (por WhatsApp o correo), descárgalo y añádelo aquí. Verás los gastos de todos juntos y podrás mandar un solo informe.</p></div>';
    return h + '</main>' + nav();
  }
  const all = []; techs.forEach(t => t.tickets.forEach(x => all.push(x)));
  const tt = R.totals(all);
  h += '<section class="card hero" style="margin-top:.9rem"><div class="k">Total del equipo</div><div class="big num">' + eur(tt.sum) + '</div><div class="sub">' + plural(techs.length, 'técnico', 'técnicos') + ' · ' + plural(tt.n, 'ticket', 'tickets') + '</div>' + summaryBar(tt) + '</section>';
  h += '<section class="section"><div class="section-h">Técnicos</div><div class="list">' + techs.map((t, i) => {
    const x = R.totals(t.tickets);
    return '<button class="row tech-row" data-act="tech" data-i="' + i + '"><span class="av">' + esc(initials(t.name)) + '</span><div class="mid"><div class="t1">' + esc(t.name) + (t.own ? ' <span class="muted small">(tú)</span>' : '') + '</div><div class="t2">' + plural(x.n, 'ticket', 'tickets') + (t.importedAt ? ' · recibido el ' + esc(shortDate(t.importedAt)) : '') + '</div></div><span class="amt num">' + eur(x.sum) + '</span></button>';
  }).join('') + '</div></section>';
  h += '<button class="btn block" style="margin-top:1rem" data-act="share-team">' + SVG(IC.send, 20, 2.1) + 'Enviar informe del equipo</button><p class="hint center">PDF con el resumen por técnico y Excel con una hoja por técnico.</p>';
  return h + '</main>' + nav();
}
function vTeamTech() {
  const t = state.techView;
  if (!t) return vTeam();
  const x = R.totals(t.tickets);
  let h = topBar(t.name, { back: true }) + '<main>';
  h += '<section class="card hero"><div class="k">' + esc(R.monthLabel(state.month)) + '</div><div class="big num">' + eur(x.sum) + '</div><div class="sub">' + plural(x.n, 'ticket', 'tickets') + '</div>' + summaryBar(x) + '</section>';
  h += '<section class="section"><div class="list">' + R.sortTickets(t.tickets).map(k => '<div class="row">' + catIcon(k.category) + '<div class="mid"><div class="t1">' + esc(k.merchant || (CAT[k.category] || CAT.varios).label) + '</div><div class="t2">' + esc([shortDate(k.date), (CAT[k.category] || CAT.varios).label, k.note].filter(Boolean).join(' · ')) + '</div></div><span class="amt num">' + eur(k.amount) + '</span></div>').join('') + '</div></section>';
  if (t.id) h += '<button class="btn danger block" style="margin-top:1.2rem" data-act="del-import">Quitar este informe</button>';
  return h + '</main>';
}

/* ----- Ajustes ----- */
function vSettings() {
  let h = topBar('Ajustes') + '<main>';
  h += '<section class="card"><div class="field" style="margin-top:0"><label for="s-name">Tu nombre y apellidos</label><input id="s-name" class="input" data-cfg="name" autocomplete="name" value="' + esc(cfg.name) + '"></div>'
    + '<div class="field"><label for="s-company">Empresa <span class="muted">(opcional, sale en el PDF)</span></label><input id="s-company" class="input" data-cfg="company" value="' + esc(cfg.company) + '"></div></section>';
  h += '<section class="card"><div class="set-row" style="padding-top:0"><div class="mid"><div class="t1" style="font-weight:600">Soy responsable de un equipo</div><div class="t2">Muestra la pestaña Equipo para juntar los Excel de tus técnicos.</div></div><button class="switch' + (cfg.boss ? ' on' : '') + '" data-act="toggle-boss" aria-label="Responsable de equipo"></button></div></section>';
  const st = state.storage;
  h += '<section class="section"><div class="section-h">Datos de este móvil</div><div class="card"><p class="small" style="margin:0 0 .7rem;color:var(--ink2)">Los tickets y sus fotos se guardan solo en este móvil. Una vez enviado el informe de un mes, puedes borrarlos para liberar espacio.</p>'
    + '<p class="small muted" style="margin:0 0 .8rem">' + (st ? plural(st.n, 'ticket guardado', 'tickets guardados') + ' · fotos: ' + (st.bytes / 1048576).toFixed(1).replace('.', ',') + ' MB' : 'Calculando…') + '</p>'
    + '<button class="btn block" data-act="purge">Borrar meses ya enviados</button></div></section>';
  if (NATIVE) {
    const u = state.upd || {};
    let line = '';
    if (u.busy) line = 'Buscando…';
    else if (u.error) line = '<span style="color:var(--danger)">No se pudo comprobar. ¿Hay conexión?</span>';
    else if (u.newer) line = '<b style="color:var(--accent)">Hay una versión nueva: ' + esc(u.ver) + '.</b>';
    else if (u.uptodate) line = 'Tienes la última versión.';
    h += '<section class="section"><div class="section-h">Actualizaciones</div><div class="card"><p class="small" style="margin:0">Versión instalada: ' + APP_VERSION + '</p>' + (line ? '<p class="small" style="margin:.4rem 0 0">' + line + '</p>' : '')
      + (u.newer ? '<button class="btn primary block" style="margin-top:.8rem" data-act="install-update"' + (u.installing ? ' disabled' : '') + '>' + (u.installing ? 'Descargando…' : 'Descargar e instalar') + '</button><p class="hint">Tus tickets se conservan al actualizar. Si Android lo pide, permite instalar desde esta app.</p>' : '<button class="btn block" style="margin-top:.8rem" data-act="check-update"' + (u.busy ? ' disabled' : '') + '>Buscar actualización</button>')
      + (u.msg ? '<div class="msg warn">' + esc(u.msg) + '</div>' : '') + '</div></section>';
  }
  h += '<p class="small muted center" style="margin-top:1.4rem">Gastos ' + APP_VERSION + ' · los datos no salen del móvil salvo cuando envías un informe.</p>';
  return h + '</main>' + nav();
}

/* ----- Bienvenida ----- */
function vWelcome() {
  return '<div class="welcome"><div class="logo">' + SVG(IC.receipt, 40, 1.8) + '</div><h2>Tus tickets de trabajo, sin papeleo</h2><p>Escanea cada ticket al pagar y a fin de mes envía la hoja de gastos en dos toques.</p>'
    + '<ol class="steps"><li><span class="n">1</span><span><b>Escanea el ticket.</b> La app lee el importe, la fecha y el comercio.</span></li><li><span class="n">2</span><span><b>Revisa y guarda.</b> Corrige lo que haga falta.</span></li><li><span class="n">3</span><span><b>Envía el mes.</b> PDF con las fotos y el Excel de administración.</span></li></ol>'
    + '<div class="field"><label for="w-name">Tu nombre y apellidos</label><input id="w-name" class="input" autocomplete="name" placeholder="Ej.: Jon Etxebarria"></div>'
    + '<div class="set-row" style="margin-top:.6rem"><div class="mid"><div style="font-weight:600">Soy responsable de un equipo</div><div class="t2">Podrás juntar los gastos de tus técnicos.</div></div><button class="switch" data-act="w-boss" aria-label="Responsable de equipo"></button></div>'
    + '<button class="btn primary block" style="margin-top:1.2rem" data-act="start">Empezar</button>'
    + '<p class="small muted center" style="margin-top:1rem">Los tickets se guardan solo en este móvil.</p></div>';
}

/* ----- Visor de fotos ----- */
function vViewer() {
  return '<div class="viewer"><div class="vtop"><span style="font-weight:600">Ticket</span><button class="icon-btn" data-act="close-viewer" aria-label="Cerrar">' + SVG(IC.close, 24) + '</button></div><div class="vimg">' + state.viewer.map(u => '<img src="' + u + '" alt="">').join('') + '</div></div>';
}

/* ---------- Fotos ---------- */
function loadImg(blob) {
  return new Promise((res, rej) => { const u = URL.createObjectURL(blob); const i = new Image(); i.onload = () => res({ img: i, url: u }); i.onerror = () => { URL.revokeObjectURL(u); rej(new Error('No se pudo abrir la imagen')); }; i.src = u; });
}
function canvasBlob(img, w, h, q) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h);
  return new Promise(res => c.toBlob(res, 'image/jpeg', q));
}
async function compress(blob) {
  const { img, url } = await loadImg(blob);
  try {
    const W = img.naturalWidth, H = img.naturalHeight;
    const s = Math.min(1, 1600 / Math.max(W, H));
    const w = Math.round(W * s), h = Math.round(H * s);
    const full = await canvasBlob(img, w, h, 0.72);
    const ts = Math.min(1, 160 / w);
    const thumb = await canvasBlob(img, Math.round(w * ts), Math.round(h * ts), 0.7);
    return { blob: full, w, h, thumb };
  } finally { URL.revokeObjectURL(url); }
}
function blobToB64(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
}
function bufToB64(buf) {
  const u = new Uint8Array(buf); let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64ToBuf(b64) { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; }

function cleanupDraft() {
  const d = state.draft;
  if (d && d.pageUrls) d.pageUrls.forEach(u => URL.revokeObjectURL(u));
  state.draft = null;
}

/* ---------- Escanear ---------- */
let scanning = false;
async function scan(intoDraft) {
  if (scanning) return;
  if (!DS) { pickImage(intoDraft); return; }
  scanning = true;
  try {
    let av = await DS.isGoogleDocumentScannerModuleAvailable();
    if (!av || !av.available) {
      busy('Preparando el escáner (solo la primera vez)…');
      try { await DS.installGoogleDocumentScannerModule(); } catch (e) { }
      for (let i = 0; i < 60 && !(av && av.available); i++) { await new Promise(r => setTimeout(r, 1000)); av = await DS.isGoogleDocumentScannerModuleAvailable(); }
      busy(false);
      if (!av || !av.available) throw new Error('escáner no disponible');
    }
    const r = await DS.scanDocument({ galleryImportAllowed: true, pageLimit: 4, resultFormats: 'JPEG', scannerMode: 'FULL' });
    const imgs = (r && r.scannedImages) || [];
    if (!imgs.length) return;
    await processImages(imgs.map(u => ({ uri: u })), intoDraft);
  } catch (e) {
    busy(false);
    const m = String((e && e.message) || e);
    if (/cancel/i.test(m)) return;
    toast('No se pudo abrir el escáner: elige o haz una foto.');
    pickImage(intoDraft);
  } finally { scanning = false; }
}
let pickTarget = false;
function pickImage(intoDraft) { pickTarget = intoDraft; const i = $('#file-img'); i.value = ''; i.click(); }
$('#file-img').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; if (f) processImages([{ file: f }], pickTarget); });

async function ocrImage(item, jpg) {
  if (!OCR) return null;
  let uri = item.uri;
  if (!uri) {
    const w = await FS.writeFile({ path: 'ocr/' + uid() + '.jpg', data: await blobToB64(jpg), directory: 'CACHE', recursive: true });
    uri = w.uri;
  }
  return OCR.processImage({ path: uri });
}

async function processImages(items, intoDraft) {
  busy('Leyendo el ticket…');
  try {
    const pages = [], ocrs = [];
    let ocrErr = null;
    for (const it of items) {
      const src = it.file || await (await fetch(CAP.convertFileSrc(it.uri))).blob();
      const c = await compress(src);
      pages.push(c);
      try { const o = await ocrImage(it, c.blob); if (o) ocrs.push(o); } catch (e) { ocrErr = e; }
    }
    // Juntamos el texto de todas las páginas (desplazadas en vertical para no mezclarlas)
    const merged = { text: ocrs.map(o => o.text || '').join('\n'), blocks: [] };
    ocrs.forEach((o, i) => (o.blocks || []).forEach(b => merged.blocks.push(Object.assign({}, b, {
      lines: (b.lines || []).map(l => Object.assign({}, l, { boundingBox: l.boundingBox ? { left: l.boundingBox.left, right: l.boundingBox.right, top: l.boundingBox.top + i * 1e6, bottom: l.boundingBox.bottom + i * 1e6 } : l.boundingBox })),
    }))));
    const p = ocrs.length ? TP.parse(merged) : null;
    const prev = intoDraft && state.draft ? state.draft : null;
    if (prev && prev.pageUrls) prev.pageUrls.forEach(u => URL.revokeObjectURL(u));
    const d = prev || { id: null, note: '', category: 'varios', date: todayIso() };
    d.pages = pages;
    d.pagesChanged = true;
    d.pageUrls = pages.map(pg => URL.createObjectURL(pg.blob));
    if (p) {
      if (p.amount != null) d.amount = p.amount;
      d.candidates = p.candidates;
      if (p.date) { d.date = p.date; d.dateGuessed = false; } else if (!prev) d.dateGuessed = true;
      if (p.merchant) d.merchant = p.merchant;
      if (p.cif) d.cif = p.cif;
      d.category = p.category || d.category;
      d.ocrText = p.text;
      d.msg = p.amount != null ? { k: 'ok', t: 'Ticket leído. Revisa que el importe y la fecha estén bien.' } : { k: 'warn', t: 'No he encontrado el importe: escríbelo tú.' };
    } else {
      d.msg = NATIVE ? { k: 'warn', t: 'No he podido leer el ticket' + (ocrErr ? ' (' + ((ocrErr && ocrErr.message) || ocrErr) + ')' : '') + '. Escribe los datos.' } : { k: 'warn', t: 'La lectura automática solo funciona en el móvil. Escribe los datos.' };
      if (!prev) d.dateGuessed = false;
    }
    state.draft = d;
    busy(false);
    if (state.view === 'review') render(); else go('review');
  } catch (e) {
    busy(false);
    toast('No se pudo procesar la imagen: ' + ((e && e.message) || e));
  }
}

function newManual() {
  cleanupDraft();
  state.draft = { id: null, amount: null, date: state.month === thisMonth() ? todayIso() : state.month + '-01', category: 'comidas', merchant: '', note: '', pages: [], pageUrls: [] };
  go('review');
}
async function editTicket(id) {
  const t = state.tickets.find(x => x.id === id);
  if (!t) return;
  cleanupDraft();
  const urls = [];
  for (let p = 0; p < (t.pages || 0); p++) { const ph = await DB.get('photos', id + ':' + p); if (ph) urls.push(URL.createObjectURL(ph.blob)); }
  state.draft = Object.assign({}, t, { pageUrls: urls, pagesChanged: false, candidates: [], msg: null });
  go('review');
}

async function saveDraft() {
  const d = state.draft;
  // Recoger lo último escrito
  const fa = document.getElementById('f-amount'); if (fa) d.amount = parseAmount(fa.value);
  const fd = document.getElementById('f-date'); if (fd) d.date = fd.value;
  if (!(d.amount > 0)) { toast('Escribe el importe del ticket.'); document.getElementById('f-amount').focus(); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date || '')) { toast('Pon la fecha del ticket.'); return; }
  if (d.date > todayIso()) { toast('La fecha no puede ser futura.'); return; }
  const month = d.date.slice(0, 7);
  const same = (await DB.byMonth('tickets', month)).find(t => t.id !== d.id && t.date === d.date && Math.abs(t.amount - d.amount) < 0.005 && (!t.merchant || !d.merchant || t.merchant.toLowerCase() === String(d.merchant).toLowerCase()));
  if (same && !confirm('Ya tienes un ticket de ' + eur(d.amount) + ' el ' + R.fmtDate(d.date) + (same.merchant ? ' en ' + same.merchant : '') + '.\n¿Guardarlo igualmente?')) return;
  const old = d.id ? await DB.get('tickets', d.id) : null;
  const t = {
    id: d.id || uid(), date: d.date, month, amount: r2(d.amount), category: CAT[d.category] ? d.category : 'varios',
    merchant: String(d.merchant || '').trim(), cif: d.cif || '', note: String(d.note || '').trim(),
    pages: d.pagesChanged ? d.pages.length : (old ? old.pages : 0), createdAt: d.createdAt || Date.now(), ocrText: d.ocrText || '',
  };
  try {
    if (d.pagesChanged) {
      for (let p = 0; p < ((old && old.pages) || 0); p++) await DB.del('photos', t.id + ':' + p);
      for (let p = 0; p < d.pages.length; p++) await DB.put('photos', { blob: d.pages[p].blob, w: d.pages[p].w, h: d.pages[p].h }, t.id + ':' + p);
      if (d.pages.length) await DB.put('thumbs', d.pages[0].thumb, t.id); else await DB.del('thumbs', t.id);
    }
    await DB.put('tickets', t);
  } catch (e) { toast('No se pudo guardar: ' + ((e && e.message) || e)); return; }
  cleanupDraft();
  const moved = month !== state.month;
  state.month = month;
  await loadMonth();
  history.back();
  toast(moved ? 'Guardado en ' + R.monthLabel(month).toLowerCase() : 'Ticket guardado · ' + eur(t.amount));
}
async function deleteTicket() {
  const d = state.draft;
  if (!d || !d.id || !confirm('¿Borrar este ticket y su foto?')) return;
  for (let p = 0; p < 8; p++) await DB.del('photos', d.id + ':' + p);
  await DB.del('thumbs', d.id);
  await DB.del('tickets', d.id);
  cleanupDraft();
  await loadMonth();
  history.back();
  toast('Ticket borrado');
}

/* ---------- Librerías de Excel/PDF (se cargan al usarlas) ---------- */
const loaded = {};
function loadScript(src) {
  if (!loaded[src]) loaded[src] = new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('No se pudo cargar ' + src)); document.head.appendChild(s); });
  return loaded[src];
}
async function needExcel() { await loadScript('vendor/exceljs.min.js'); }
async function needPdf() { await loadScript('vendor/jspdf.umd.min.js'); await loadScript('vendor/jspdf.plugin.autotable.min.js'); }

async function getPhoto(id, p) {
  const ph = await DB.get('photos', id + ':' + p);
  if (!ph) return null;
  return { bytes: new Uint8Array(await ph.blob.arrayBuffer()), w: ph.w, h: ph.h };
}

async function shareFiles(files, title) {
  if (!SH) {
    // En el navegador: descargar
    files.forEach(f => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([f.buf], { type: f.mime })); a.download = f.name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); });
    return true;
  }
  try { await FS.rmdir({ path: 'informes', directory: 'CACHE', recursive: true }); } catch (e) { }
  const uris = [];
  for (const f of files) { const w = await FS.writeFile({ path: 'informes/' + f.name, data: bufToB64(f.buf), directory: 'CACHE', recursive: true }); uris.push(w.uri); }
  busy(false);
  try { await SH.share({ title, text: title, files: uris, dialogTitle: 'Enviar informe' }); return true; }
  catch (e) { if (/cancel/i.test(String((e && e.message) || e))) return false; throw e; }
}

async function shareMonth(which) {
  if (!state.tickets.length) return;
  busy('Preparando el informe…');
  try {
    const data = { name: cfg.name || 'Sin nombre', company: cfg.company, month: state.month, tickets: state.tickets, getPhoto };
    const base = R.fileBase(cfg.name, state.month);
    const files = [];
    if (which !== 'xlsx') { await needPdf(); files.push({ name: base + '.pdf', mime: 'application/pdf', buf: await R.buildPdf(data) }); }
    if (which !== 'pdf') { await needExcel(); files.push({ name: base + '.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buf: await R.buildExcel(data) }); }
    const ok = await shareFiles(files, 'Gastos ' + R.monthLabel(state.month) + (cfg.name ? ' · ' + cfg.name : ''));
    busy(false);
    if (ok) { state.shared = state.month; render(); }
  } catch (e) { busy(false); toast('No se pudo preparar el informe: ' + ((e && e.message) || e)); }
}
async function shareTeam() {
  const techs = teamTechs();
  if (!techs.length) return;
  busy('Preparando el informe del equipo…');
  try {
    await needPdf(); await needExcel();
    const data = { month: state.month, company: cfg.company, techs };
    const base = 'Gastos_equipo_' + state.month;
    const files = [
      { name: base + '.pdf', mime: 'application/pdf', buf: await R.buildTeamPdf(data) },
      { name: base + '.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buf: await R.buildTeamExcel(data) },
    ];
    await shareFiles(files, 'Gastos del equipo · ' + R.monthLabel(state.month));
    busy(false);
  } catch (e) { busy(false); toast('No se pudo preparar el informe: ' + ((e && e.message) || e)); }
}

/* ---------- Importar el Excel de un técnico ---------- */
async function importTech() {
  if (GN) {
    try {
      const r = await GN.pickFile();
      if (!r || r.cancelled) return;
      await importBuffer(b64ToBuf(r.data), r.name);
    } catch (e) { busy(false); toast('No se pudo leer el archivo: ' + ((e && e.message) || e)); }
  } else { const i = $('#file-xlsx'); i.value = ''; i.click(); }
}
$('#file-xlsx').addEventListener('change', async e => {
  const f = e.target.files && e.target.files[0];
  if (f) { try { await importBuffer(await f.arrayBuffer(), f.name); } catch (er) { busy(false); toast((er && er.message) || String(er)); } }
});
async function importBuffer(buf, fname) {
  busy('Leyendo el Excel…');
  await needExcel();
  let rep;
  try { rep = await R.parseTechExcel(buf); }
  catch (e) { busy(false); toast(/app de gastos/.test(String(e.message)) ? 'Ese Excel no es de la app de gastos.' : 'No se pudo leer ' + (fname || 'el archivo') + '.'); return; }
  busy(false);
  if (cfg.name && rep.name.toLowerCase() === cfg.name.toLowerCase() && !confirm('Este Excel es tuyo (' + rep.name + '). Tus gastos ya salen en el equipo. ¿Añadirlo igualmente?')) return;
  const id = rep.month + '|' + rep.name.toLowerCase();
  const prev = await DB.get('team', id);
  if (prev && !confirm('Ya tenías el informe de ' + rep.name + ' de ' + R.monthLabel(rep.month).toLowerCase() + '. ¿Sustituirlo por este?')) return;
  await DB.put('team', { id, name: rep.name, month: rep.month, tickets: rep.tickets, importedAt: todayIso() });
  state.month = rep.month;
  await loadMonth();
  render();
  toast(rep.name + ': ' + plural(rep.tickets.length, 'ticket', 'tickets') + ' · ' + R.monthLabel(rep.month));
}

/* ---------- Mantenimiento ---------- */
async function refreshStorage() {
  const tickets = await DB.all('tickets');
  let bytes = 0;
  await DB.req('photos', 'readonly', o => { const c = o.openCursor(); c.onsuccess = () => { const cur = c.result; if (cur) { bytes += (cur.value && cur.value.blob && cur.value.blob.size) || 0; cur.continue(); } }; return c; });
  state.storage = { n: tickets.length, bytes };
  if (state.view === 'settings') render();
}
async function purgeSent() {
  const months = Object.keys(cfg.sent).filter(m => m < thisMonth()).sort();
  if (!months.length) { toast('No hay meses anteriores marcados como enviados.'); return; }
  const tickets = (await DB.all('tickets')).filter(t => months.includes(t.month));
  if (!tickets.length) { toast('Ya no quedan tickets de los meses enviados.'); return; }
  if (!confirm('Se borrarán ' + plural(tickets.length, 'ticket', 'tickets') + ' y sus fotos de: ' + months.map(m => R.monthLabel(m).toLowerCase()).join(', ') + '.\nNo se puede deshacer. ¿Seguir?')) return;
  busy('Borrando…');
  for (const t of tickets) { for (let p = 0; p < (t.pages || 0); p++) await DB.del('photos', t.id + ':' + p); await DB.del('thumbs', t.id); await DB.del('tickets', t.id); }
  busy(false);
  await loadMonth(); await refreshStorage();
  toast('Espacio liberado');
}

/* ---------- Actualizaciones (desde GitHub) ---------- */
function cmpVer(a, b) { const x = String(a).replace(/^v/, '').split('.').map(Number), y = String(b).replace(/^v/, '').split('.').map(Number); for (let i = 0; i < 3; i++) { const p = x[i] || 0, q = y[i] || 0; if (p !== q) return p > q ? 1 : -1; } return 0; }
async function checkUpdate(silent) {
  if (!NATIVE) return;
  state.upd = { busy: true };
  if (!silent && state.view === 'settings') render();
  try {
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 12000);
    const r = await fetch('https://api.github.com/repos/' + REPO + '/releases/latest', { headers: { Accept: 'application/vnd.github+json' }, signal: ctl.signal });
    clearTimeout(to);
    if (r.status === 404) state.upd = { uptodate: true };
    else {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json(), ver = String(j.tag_name || '').replace(/^v/, '');
      const asset = (j.assets || []).find(a => /\.apk$/i.test(a.name));
      state.upd = (ver && asset && cmpVer(ver, APP_VERSION) > 0) ? { newer: true, ver, url: asset.browser_download_url } : { uptodate: true };
    }
  } catch (e) { state.upd = silent ? null : { error: true }; }
  if (state.view === 'settings' || (state.view === 'home' && state.upd && state.upd.newer)) render();
}
async function installUpdate() {
  const u = state.upd; if (!u || !u.url) return;
  if (!GN) { location.href = u.url; return; }
  u.installing = true; u.msg = ''; render();
  try {
    const r = await GN.installApk({ url: u.url });
    if (r && r.needsPermission) u.msg = 'Android necesita tu permiso: activa «Permitir de esta fuente», vuelve a la app y pulsa otra vez.';
    else u.msg = 'Descargada. Si no ves la pantalla de instalación, pulsa «Instalar» en el aviso.';
  } catch (e) { u.msg = 'No se pudo instalar desde la app. Te abro la descarga en el navegador.'; try { GN.openUrl({ url: u.url }); } catch (x) { } }
  u.installing = false; render();
}

/* ---------- Eventos ---------- */
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const a = el.dataset.act;
  switch (a) {
    case 'tab': {
      const v = el.dataset.v;
      if (v === state.view) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      if (v === 'settings') refreshStorage();
      go(v); break;
    }
    case 'back': back(); break;
    case 'month': {
      const m = addMonth(state.month, +el.dataset.d);
      if (m > thisMonth()) return;
      state.month = m; await loadMonth(); render(); break;
    }
    case 'scan': cleanupDraft(); scan(false); break;
    case 'rescan': scan(true); break;
    case 'manual': newManual(); break;
    case 'edit': editTicket(el.dataset.id); break;
    case 'cat': state.draft.category = el.dataset.k; document.querySelectorAll('.cat').forEach(c => c.classList.toggle('on', c.dataset.k === el.dataset.k)); break;
    case 'pick-amount': {
      const d = state.draft, v = +el.dataset.v, old = d.amount;
      d.amount = v; d.candidates = [v].concat((d.candidates || []).filter(x => x !== v && x !== old)).concat(old ? [old] : []);
      render(); break;
    }
    case 'zoom': if (state.draft && state.draft.pageUrls && state.draft.pageUrls.length) { state.viewer = state.draft.pageUrls; history.pushState({ v: state.view, viewer: 1 }, ''); render(); } break;
    case 'close-viewer': back(); break;
    case 'save': saveDraft(); break;
    case 'del-ticket': deleteTicket(); break;
    case 'share': shareMonth(el.dataset.w); break;
    case 'mark-sent': cfg.sent[state.month] = todayIso(); saveCfg(); state.shared = null; render(); toast('Marcado como enviado'); break;
    case 'unsent': delete cfg.sent[state.month]; saveCfg(); render(); break;
    case 'import': importTech(); break;
    case 'tech': state.techView = teamTechs()[+el.dataset.i]; go('teamtech'); break;
    case 'del-import': {
      const t = state.techView;
      if (t && t.id && confirm('¿Quitar el informe de ' + t.name + '?')) { await DB.del('team', t.id); await loadMonth(); state.techView = null; back(); }
      break;
    }
    case 'share-team': shareTeam(); break;
    case 'toggle-boss': cfg.boss = !cfg.boss; saveCfg(); await loadMonth(); render(); break;
    case 'w-boss': el.classList.toggle('on'); break;
    case 'start': {
      const n = $('#w-name').value.trim();
      if (!n) { toast('Escribe tu nombre: sale en el informe.'); $('#w-name').focus(); return; }
      cfg.name = n; cfg.boss = $('[data-act="w-boss"]').classList.contains('on'); saveCfg();
      await loadMonth(); go('home', { replace: true }); break;
    }
    case 'purge': purgeSent(); break;
    case 'check-update': checkUpdate(false); break;
    case 'install-update': installUpdate(); break;
  }
});
document.addEventListener('change', e => {
  const k = e.target.dataset && e.target.dataset.cfg;
  if (k) { cfg[k] = e.target.value.trim(); saveCfg(); toast('Guardado'); }
});

/* ---------- Arranque ---------- */
(async function boot() {
  try { await DB.open(); } catch (e) { $('#app').innerHTML = '<div class="welcome"><h2>No se pudo abrir el almacenamiento</h2><p>' + esc((e && e.message) || e) + '</p></div>'; return; }
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { }
  await loadMonth();
  state.view = cfg.name ? 'home' : 'welcome';
  history.replaceState({ v: state.view }, '');
  render();
  if (NATIVE) setTimeout(() => checkUpdate(true), 2500);
})();
