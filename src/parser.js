/* Lectura de tickets: a partir del texto que reconoce el móvil (ML Kit),
 * deduce importe total, fecha, comercio, CIF y categoría.
 * Funciona sin conexión. Si algo no se reconoce bien, el usuario lo corrige
 * en la pantalla de revisión (se le ofrecen los importes encontrados). */
(function (root) {
  'use strict';

  const CATS = ['comidas', 'parking', 'peajes', 'gasoil', 'hotel', 'varios'];

  /* ---------- Normalización ---------- */
  function norm(s) {
    return String(s || '')
      .toUpperCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[“”«»]/g, '"')
      .replace(/\s+/g, ' ')
      .trim();
  }
  // Errores típicos del reconocimiento dentro de cifras: O→0, l/I→1, S→5 (solo entre dígitos)
  function fixDigits(s) {
    return s
      .replace(/(\d)[Oo](?=\d)/g, '$10').replace(/(\d)[Oo](?=[,.]\d)/g, '$10')
      .replace(/([,.]\d)[Oo]\b/g, '$10')
      .replace(/(\d)[lI|](?=\d)/g, '$11')
      .replace(/(\d)\s+([,.])\s*(\d{2})\b/g, '$1$2$3')   // "12 ,50" → "12,50"
      .replace(/(\d)([,.])\s+(\d{2})\b/g, '$1$2$3');     // "12, 50" → "12,50"
  }

  /* ---------- Filas visuales ----------
   * ML Kit separa a veces la etiqueta ("TOTAL") y la cifra ("23,40") en bloques
   * distintos si están en columnas. Reagrupamos las líneas que están a la misma
   * altura para reconstruir cada renglón del ticket. */
  function buildRows(ocr) {
    const lines = [];
    const blocks = (ocr && ocr.blocks) || [];
    for (const b of blocks) {
      for (const l of (b.lines || [])) {
        const bb = l.boundingBox || {};
        if (l.text && bb && isFinite(bb.top) && isFinite(bb.bottom)) {
          lines.push({ text: l.text, left: +bb.left || 0, right: +bb.right || 0, top: +bb.top, bottom: +bb.bottom });
        }
      }
    }
    if (!lines.length) {
      // Sin posiciones: usamos el texto tal cual, renglón a renglón.
      return String((ocr && ocr.text) || '').split(/\r?\n/).map(t => t.trim()).filter(Boolean).map((t, i) => ({ text: t, y: i, h: 1 }));
    }
    lines.forEach(l => { l.cy = (l.top + l.bottom) / 2; l.h = Math.max(1, l.bottom - l.top); });
    lines.sort((a, b) => a.cy - b.cy);
    const rows = [];
    for (const l of lines) {
      const r = rows.length ? rows[rows.length - 1] : null;
      if (r && Math.abs(l.cy - r.cy) < Math.min(l.h, r.h) * 0.6) {
        r.items.push(l);
        r.cy = (r.cy * (r.items.length - 1) + l.cy) / r.items.length;
        r.h = Math.max(r.h, l.h);
      } else {
        rows.push({ items: [l], cy: l.cy, h: l.h });
      }
    }
    return rows.map(r => {
      r.items.sort((a, b) => a.left - b.left);
      return { text: r.items.map(i => i.text).join('  '), y: r.cy, h: r.h };
    });
  }

  /* ---------- Importes ---------- */
  const AMOUNT_RE = /(?:^|[^\d,.])(-?\d{1,3}(?:[.\s]\d{3})+|-?\d{1,5})\s?[,.]\s?(\d{2})(?![\d])/g;
  function amountsIn(text) {
    const out = [];
    // Quitamos antes las fechas (30.11.2026) para no confundirlas con importes
    const t = fixDigits(text).replace(/\b\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}\b/g, ' ');
    let m;
    AMOUNT_RE.lastIndex = 0;
    while ((m = AMOUNT_RE.exec(t))) {
      const ent = m[1].replace(/[.\s]/g, '');
      const v = parseFloat(ent + '.' + m[2]);
      if (isFinite(v) && v > 0 && v < 20000) out.push(Math.round(v * 100) / 100);
    }
    return out;
  }

  const RE_TOTAL_STRONG = /\b(TOTAL\s*(A\s*PAGAR|EUR|EUROS|€|TICKET|FACTURA|COMPRA|IVA\s*INC\w*|\(IVA)|IMPORTE\s*TOTAL|TOTAL\s*IMPORTE|A\s*PAGAR|TOTAL\s*:)/;
  const RE_TOTAL = /\bTOTAL\b/;
  const RE_TOTAL_BAD = /SUB\s*-?\s*TOTAL|TOTAL\s*(BASE|IVA\s*\d|CUOTA|DTO|DESC|ARTIC|UDS|UNID|LINEAS|PUNTOS|AHORRO|SIN\s*IVA|NETO)|BASE\s*IMPONIBLE/;
  const RE_PAID = /\b(IMPORTE|PAGADO|PAGO|COBRADO|VENTA|CARGO)\b/;
  const RE_CARD = /\b(TARJETA|VISA|MASTERCARD|MAESTRO|AMEX|CONTACTLESS|DEBITO|CREDITO|DATAFONO|AUTORIZ|TPV|CARD)\b/;
  const RE_BAD = /\b(ENTREGAD\w*|EFECTIVO|CAMBIO|DEVOLU\w*|BASE|B\.?\s?IMP|IVA|I\.V\.A|CUOTA|PRECIO|P\.?\s?U\.?|PVP\/L|EUR\/L|€\/L|\/L\b|LITROS?|LTS?|DTO|DESCUENTO|AHORRO|PUNTOS|SALDO|PROPINA|CANTIDAD|UDS|KG|TEL\w*|CIF|NIF)\b/;

  function findTotal(rows) {
    const cands = new Map(); // valor → puntuación
    const freq = new Map();
    const add = (v, s) => { cands.set(v, Math.max(cands.has(v) ? cands.get(v) : -99, s)); };
    rows.forEach((r, idx) => {
      const n = norm(r.text);
      const vals = amountsIn(r.text);
      if (!vals.length) return;
      vals.forEach(v => freq.set(v, (freq.get(v) || 0) + 1));
      let s = 0;
      const strong = RE_TOTAL_STRONG.test(n) && !RE_TOTAL_BAD.test(n);
      if (strong) s += 14;
      else if (RE_TOTAL.test(n) && !RE_TOTAL_BAD.test(n)) s += 10;
      if (RE_PAID.test(n)) s += 5;
      if (RE_CARD.test(n)) s += 4;
      if (RE_BAD.test(n) && !strong) s -= 8;
      if (RE_TOTAL_BAD.test(n)) s -= 6;
      // En las filas con etiqueta, la cifra relevante suele ser la última (columna derecha)
      vals.forEach((v, i) => add(v, s + (i === vals.length - 1 ? 1 : 0)));
    });
    // "TOTAL" en un renglón sin cifra: mirar el siguiente
    rows.forEach((r, idx) => {
      const n = norm(r.text);
      if (RE_TOTAL.test(n) && !RE_TOTAL_BAD.test(n) && !amountsIn(r.text).length && rows[idx + 1]) {
        amountsIn(rows[idx + 1].text).forEach(v => add(v, 9));
      }
    });
    if (!cands.size) return { total: null, candidates: [] };
    // Las cifras que se repiten (total, pago con tarjeta) ganan un poco
    for (const [v, s] of cands) {
      const f = freq.get(v) || 1;
      if (f > 1) cands.set(v, s + Math.min(3, f - 1) * 2);
    }
    const sorted = [...cands.entries()].sort((a, b) => (b[1] - a[1]) || (b[0] - a[0]));
    let total = sorted[0][0];
    // Sin ninguna etiqueta clara: el mayor importe que no sea entrega/cambio
    if (sorted[0][1] <= 1) {
      const ok = sorted.filter(e => e[1] >= 0).map(e => e[0]);
      if (ok.length) total = Math.max.apply(null, ok);
    }
    const candidates = [total].concat(sorted.map(e => e[0]).filter(v => v !== total)).slice(0, 8);
    return { total, candidates };
  }

  /* ---------- Fecha ---------- */
  const MONTHS = { ENE: 1, JAN: 1, FEB: 2, MAR: 3, ABR: 4, APR: 4, MAY: 5, JUN: 6, JUL: 7, AGO: 8, AUG: 8, SEP: 9, SET: 9, OCT: 10, NOV: 11, DIC: 12, DEC: 12 };
  function validDate(y, m, d, today) {
    if (y < 100) y += 2000;
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(y, m - 1, d);
    if (dt.getMonth() !== m - 1) return null;
    const t = today || new Date();
    const diff = (dt - new Date(t.getFullYear(), t.getMonth(), t.getDate())) / 86400000;
    if (diff > 1 || diff < -400) return null;
    return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }
  function findDate(rows, today) {
    let best = null, bestScore = -1;
    for (const r of rows) {
      const n = norm(fixDigits(r.text));
      const hint = /FECHA|DATE|F\.\s?EXP|DIA\b/.test(n) ? 2 : 0;
      const found = [];
      let m;
      const r1 = /\b(\d{1,2})\s?[\/\-.]\s?(\d{1,2})\s?[\/\-.]\s?(\d{4}|\d{2})\b/g;
      while ((m = r1.exec(n))) found.push(validDate(+m[3], +m[2], +m[1], today));
      const r2 = /\b(20\d{2})[\/\-.](\d{1,2})[\/\-.](\d{1,2})\b/g;
      while ((m = r2.exec(n))) found.push(validDate(+m[1], +m[2], +m[3], today));
      const r3 = /\b(\d{1,2})[\s\-\/.]*(ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|SET|OCT|NOV|DIC|JAN|APR|AUG|DEC)[A-Z]*\.?[\s\-\/.,]*(\d{4}|\d{2})\b/g;
      while ((m = r3.exec(n))) found.push(validDate(+m[3], MONTHS[m[2]], +m[1], today));
      for (const f of found) {
        if (f && (hint + 1) > bestScore) { best = f; bestScore = hint + 1; }
      }
    }
    return best;
  }

  /* ---------- CIF / NIF ---------- */
  function findCif(rows) {
    let fallback = null;
    for (const r of rows) {
      const n = norm(r.text).replace(/O(?=\d{6})/g, '0');
      const m = /\b([ABCDEFGHJNPQRSUVW])[\s\-.]?(\d{2})[\s\-.]?(\d{3})[\s\-.]?(\d{2})[\s\-.]?([0-9A-J])\b/.exec(n);
      if (m) {
        const v = m[1] + m[2] + m[3] + m[4] + m[5];
        if (/C\.?\s?I\.?\s?F|N\.?\s?I\.?\s?F/.test(n)) return v;
        if (!fallback) fallback = v;
      }
    }
    return fallback;
  }

  /* ---------- Comercio ---------- */
  const BRANDS = [
    ['REPSOL', 'Repsol'], ['MOEVE', 'Moeve'], ['CEPSA', 'Cepsa'], ['PETRONOR', 'Petronor'], ['GALP', 'Galp'], ['SHELL', 'Shell'],
    ['\\bBP\\b', 'BP'], ['BALLENOIL', 'Ballenoil'], ['PLENOIL', 'Plenoil'], ['PETROPRIX', 'Petroprix'], ['\\bAVIA\\b', 'Avia'], ['DISA\\b', 'Disa'],
    ['CARREFOUR', 'Carrefour'], ['EROSKI', 'Eroski'], ['MERCADONA', 'Mercadona'], ['\\bLIDL\\b', 'Lidl'], ['ALCAMPO', 'Alcampo'],
    ['MC ?DONALD', "McDonald's"], ['BURGER KING', 'Burger King'], ['TELEPIZZA', 'Telepizza'], ['\\bVIPS\\b', 'VIPS'], ['RODILLA', 'Rodilla'],
    ['STARBUCKS', 'Starbucks'], ['100 MONTADITOS', '100 Montaditos'], ['\\bAREAS\\b', 'Areas'], ['SERHS', 'Serhs'],
    ['\\bNH\\b', 'NH Hoteles'], ['MELIA', 'Meliá'], ['\\bIBIS\\b', 'Ibis'], ['B ?& ?B HOTEL', 'B&B Hotels'], ['EUROSTARS', 'Eurostars'], ['PARADOR', 'Parador'],
    ['BIDEGI', 'Bidegi'], ['INTERBIAK', 'Interbiak'], ['AUDASA', 'Audasa'], ['AVASA', 'Avasa'], ['AUCALSA', 'Aucalsa'], ['ABERTIS', 'Abertis'], ['AUMAR', 'Aumar'], ['ITINERE', 'Itínere'],
    ['EMPARK', 'Empark'], ['TELPARK', 'Telpark'], ['\\bSABA\\b', 'Saba'], ['INDIGO', 'Indigo'], ['PARKIA', 'Parkia'], ['ELEFANTE AZUL', 'Elefante Azul'],
  ];
  const SKIP_ROW = /FACTURA|SIMPLIFICADA|TICKET|RECIBO|C\.?\s?I\.?\s?F|N\.?\s?I\.?\s?F|\bTEL|TFNO|FAX|WWW|@|HTTP|\bC\/|CALLE|\bAVDA|AVENIDA|\bPLAZA|\bPOL\.|POLIGONO|CTRA|CARRETERA|\bKM\b|\bCP\b|\d{5}|BIENVENID|GRACIAS|COPIA|CLIENTE|ATENDIDO|CAJA|MESA|FECHA|HORA/;
  function title(s) {
    return s.toLowerCase().replace(/(^|[\s\-'(./])([a-zñáéíóúü])/g, (m, a, b) => a + b.toUpperCase())
      .replace(/\b(S\.?l\.?u?|S\.?a\.?|Sl|Sa|Slu|Sll)\b\.?/gi, m => m.toUpperCase());
  }
  function findMerchant(rows) {
    const all = norm(rows.map(r => r.text).join(' \n '));
    for (const [re, name] of BRANDS) if (new RegExp(re).test(all)) return name;
    const top = rows.slice(0, Math.max(4, Math.ceil(rows.length * 0.35)));
    for (const r of top) {
      const n = norm(r.text);
      const letters = (n.match(/[A-ZÑ]/g) || []).length;
      if (letters < 3 || SKIP_ROW.test(n)) continue;
      if (/^\W*$/.test(n) || amountsIn(r.text).length) continue;
      if (letters / n.replace(/\s/g, '').length < 0.6) continue;
      return title(r.text.replace(/\s{2,}/g, ' ').trim()).slice(0, 40);
    }
    return '';
  }

  /* ---------- Categoría ---------- */
  const CAT_RULES = {
    gasoil: [/GASOLEO|DIESEL|GASOLINA|SIN PLOMO|\bSP ?9[58]\b|\bE10\b|\bE5\b|\bB7\b|ADBLUE|CARBURANTE|SURTIDOR|\bLITROS?\b|EUR\/L|€\/L|E\.S\.|ESTACION DE SERVICIO|EFITEC|DIESEL E\+|BIODIESEL/, 3,
      /REPSOL|MOEVE|CEPSA|PETRONOR|GALP|SHELL|\bBP\b|BALLENOIL|PLENOIL|PETROPRIX|\bAVIA\b/, 1],
    peajes: [/PEAJE|AUTOPISTA|\bAP-? ?\d|\bA-?8\b.*PEAJE|TELEPEAJE|VIA ?T\b|BIDEGI|INTERBIAK|AUDASA|AVASA|AUCALSA|ABERTIS|AUMAR|AUTEMA|ITINERE|AUSOL|\bTOLL\b|PLAZA DE PEAJE|VEHICULO LIGERO|CATEGORIA [12]\b/, 4],
    parking: [/PARKING|APARCAMIENTO|ESTACIONAMIENTO|\bOTA\b|ZONA AZUL|EMPARK|TELPARK|\bSABA\b|INDIGO|PARKIA|LAVADO|LAVADERO|TUNEL|ASPIRA|CAR ?WASH|\bWASH\b|ELEFANTE AZUL|PRONTOWASH|PRONTO WASH|TIEMPO ESTANCIA|ENTRADA.*SALIDA/, 4],
    hotel: [/HOTEL|HOSTAL|ALOJAMIENTO|HABITACION|PERNOCT|\bNOCHES?\b|CHECK ?IN|CHECK ?OUT|BOOKING|APARTAMENTO|PENSION|PARADOR|TASA TURISTICA|DESAYUNO INCLUIDO|\bHAB\.? ?\d/, 4],
    comidas: [/RESTAURANTE|\bREST\.|\bBAR\b|CAFETERIA|CAFE\b|MENU|COMIDA|CENA|BOCADILLO|BOCATA|PINTXO|PINCHO|RACION|COMENSAL|CAMARERO|ASADOR|SIDRERIA|TABERNA|BRASERIA|PIZZ|BURGER|MC ?DONALD|\bVIPS\b|RODILLA|STARBUCKS|MONTADITOS|\bAREAS\b|SERHS|CERVEZA|\bCANA\b|REFRESCO|AGUA MINERAL|POSTRE|CAFE CON LECHE|COCA ?COLA|KAS\b|MOSTO|VINO|ENSALADA|PLATO/, 2],
  };
  function findCategory(rows) {
    const all = norm(rows.map(r => r.text).join(' \n '));
    const score = {};
    for (const c of Object.keys(CAT_RULES)) {
      const rule = CAT_RULES[c];
      let s = 0;
      for (let i = 0; i < rule.length; i += 2) {
        const re = new RegExp(rule[i].source, 'g');
        const hits = (all.match(re) || []).length;
        s += Math.min(hits, 3) * rule[i + 1];
      }
      score[c] = s;
    }
    // Una gasolinera también vende comida: si hay litros o carburante, es gasoil
    const best = Object.keys(score).sort((a, b) => score[b] - score[a])[0];
    return score[best] >= 2 ? best : 'varios';
  }

  function parse(ocr, today) {
    const rows = buildRows(ocr);
    const t = findTotal(rows);
    return {
      amount: t.total,
      candidates: t.candidates,
      date: findDate(rows, today),
      merchant: findMerchant(rows),
      cif: findCif(rows),
      category: findCategory(rows),
      text: rows.map(r => r.text).join('\n'),
    };
  }

  const api = { parse, buildRows, amountsIn, findTotal, findDate, findCif, findMerchant, findCategory, CATS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TicketParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
