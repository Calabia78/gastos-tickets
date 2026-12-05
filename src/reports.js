/* Informes del mes: Excel (misma plantilla que usa administración + detalle)
 * y PDF (resumen, listado y fotos de los tickets). También el informe del equipo
 * y la lectura de los Excel que envían los técnicos. */
(function (root) {
  'use strict';

  const CATS = [
    { k: 'comidas', label: 'Comidas', long: 'Comidas', col: 'B', color: '#D9692F' },
    { k: 'parking', label: 'Parking y lavado', long: 'Estacionamientos y lavados', col: 'C', color: '#3A6FC0' },
    { k: 'peajes', label: 'Peajes', long: 'Peajes', col: 'D', color: '#8350BF' },
    { k: 'gasoil', label: 'Gasoil', long: 'Gasoil', col: 'E', color: '#B8860B' },
    { k: 'hotel', label: 'Hotel', long: 'Hotel', col: 'K', color: '#1F8F82' },
    { k: 'varios', label: 'Varios', long: 'Varios', col: 'F', color: '#6D7873' },
  ];
  const CAT = {}; CATS.forEach(c => { CAT[c.k] = c; });
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const APP_MARK = 'gastos-tickets-v1';

  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  function monthLabel(ym) { const [y, m] = ym.split('-').map(Number); return cap(MESES[m - 1]) + ' ' + y; }
  function daysIn(ym) { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); }
  function dObj(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); }
  // ExcelJS guarda las fechas en UTC: medianoche UTC para que el día no se desplace
  function utcDate(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); }
  function fmtDate(iso) { const [y, m, d] = iso.split('-'); return d + '/' + m + '/' + y; }
  function eur(v) {
    const n = Math.round((+v || 0) * 100) / 100;
    const s = n.toFixed(2).split('.');
    s[0] = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return s[0] + ',' + s[1] + ' €';
  }
  const r2 = v => Math.round(v * 100) / 100;
  function sortTickets(t) { return t.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt || 0) - (b.createdAt || 0))); }
  function totals(tickets) {
    const by = {}; CATS.forEach(c => { by[c.k] = { n: 0, sum: 0 }; });
    let sum = 0;
    tickets.forEach(t => { const c = by[t.category] || by.varios; c.n++; c.sum = r2(c.sum + t.amount); sum = r2(sum + t.amount); });
    return { by, sum, n: tickets.length, days: new Set(tickets.map(t => t.date)).size };
  }
  function safeName(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'tecnico';
  }
  function fileBase(name, ym) { return 'Gastos_' + safeName(name) + '_' + ym; }

  /* ============ EXCEL ============ */
  const GREEN = 'FF0E6B55', GREEN_SOFT = 'FFE2F0EA', GREY = 'FFF2F3F1', LINE = 'FFD5DAD6';
  const EUR_FMT = '#,##0.00 "€";-#,##0.00 "€";""';
  const thin = { style: 'thin', color: { argb: LINE } };
  const box = { top: thin, left: thin, bottom: thin, right: thin };

  // Hoja con el mismo formato que la plantilla de administración (Hoja1: A1:L34)
  function fillTemplateSheet(ws, name, ym, tickets) {
    const heads = ['DIA', 'COMIDAS', 'ESTACIONAMIENTOS Y LAVADOS', 'PEAJES', 'GASOIL', 'VARIOS', 'COMENTARIOS', 'KILOMETROS', 'ITINERARIOS', 'DIETAS', 'HOTEL', 'MANUTENCIÓN '];
    const widths = [7, 12, 16, 11, 11, 11, 34, 12, 22, 11, 11, 14];
    widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    ws.getRow(1).values = heads;
    ws.getRow(1).height = 32;
    ws.getRow(1).eachCell(c => {
      c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 9 };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } };
      c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      c.border = box;
    });
    const nd = daysIn(ym);
    const [y, m] = ym.split('-').map(Number);
    // Agrupar por día y concepto
    const cell = {}; const notes = {};
    tickets.forEach(t => {
      const d = +t.date.slice(8, 10);
      const key = d + '|' + (CAT[t.category] ? t.category : 'varios');
      (cell[key] = cell[key] || []).push(t.amount);
      const txt = [t.merchant, t.note].filter(Boolean).join(': ');
      if (txt) (notes[d] = notes[d] || []).push(txt);
    });
    for (let d = 1; d <= 31; d++) {
      const r = ws.getRow(d + 1);
      r.getCell(1).value = d;
      const valid = d <= nd;
      const wd = valid ? new Date(y, m - 1, d).getDay() : -1;
      CATS.forEach(c => {
        const arr = cell[d + '|' + c.k];
        if (!arr) return;
        const sum = r2(arr.reduce((a, b) => a + b, 0));
        // Varios tickets el mismo día: se ve el desglose en la fórmula (=12,5+8,3)
        r.getCell(c.col).value = arr.length > 1 ? { formula: arr.map(v => String(v)).join('+'), result: sum } : sum;
      });
      if (notes[d]) r.getCell('G').value = notes[d].join(' · ');
      for (let ci = 1; ci <= 12; ci++) {
        const c = r.getCell(ci);
        c.border = box;
        c.font = { size: 10, color: { argb: valid ? 'FF16201C' : 'FFB0B7B3' } };
        if ([2, 3, 4, 5, 6, 10, 11, 12].includes(ci)) c.numFmt = EUR_FMT;
        if (ci === 1) c.alignment = { horizontal: 'center' };
        if (ci === 7 || ci === 9) c.alignment = { wrapText: true, vertical: 'top' };
        if (!valid || wd === 0 || wd === 6) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREY } };
      }
    }
    const tr = ws.getRow(33);
    tr.getCell(1).value = 'TOTAL';
    // Ojo: ExcelJS descarta un resultado 0 en las fórmulas, así que las sumas se guardan aparte
    const sums = {};
    ['B', 'C', 'D', 'E', 'F', 'J', 'K', 'L'].forEach(col => {
      let res = 0;
      for (let d = 2; d <= 32; d++) { const v = ws.getCell(col + d).value; res += typeof v === 'number' ? v : (v && +v.result) || 0; }
      sums[col] = r2(res);
      tr.getCell(col).value = { formula: 'SUM(' + col + '2:' + col + '32)', result: sums[col] };
    });
    for (let ci = 1; ci <= 12; ci++) {
      const c = tr.getCell(ci);
      c.font = { bold: true, size: 10 };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN_SOFT } };
      c.border = { top: { style: 'medium', color: { argb: GREEN } }, bottom: thin, left: thin, right: thin };
      if ([2, 3, 4, 5, 6, 10, 11, 12].includes(ci)) c.numFmt = EUR_FMT;
    }
    const a34 = ws.getCell('A34');
    a34.value = { formula: 'B33+C33+F33+J33', result: r2(sums.B + sums.C + sums.F + sums.J) };
    a34.numFmt = EUR_FMT; a34.font = { bold: true, size: 10 };
    // Datos del técnico, a la derecha (fuera de la zona de la plantilla)
    ws.getColumn(14).width = 11; ws.getColumn(15).width = 28;
    [['Técnico', name], ['Mes', monthLabel(ym)], ['Tickets', tickets.length], ['Total', r2(tickets.reduce((a, t) => a + t.amount, 0))]].forEach((p, i) => {
      const a = ws.getCell(1 + i, 14), b = ws.getCell(1 + i, 15);
      a.value = p[0]; b.value = p[1];
      a.font = { bold: true, size: 9, color: { argb: 'FF4A5550' } };
      b.font = { bold: i === 0 || i === 3, size: 10 };
      if (i === 3) b.numFmt = EUR_FMT;
      if (i === 2) b.alignment = { horizontal: 'left' };
    });
    ws.views = [{ state: 'frozen', ySplit: 1, xSplit: 1 }];
    ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } };
  }

  function fillDetailSheet(ws, tickets, withTech) {
    const heads = (withTech ? ['Técnico'] : []).concat(['Nº', 'Fecha', 'Día', 'Concepto', 'Comercio', 'CIF', 'Importe', 'Comentario']);
    const widths = (withTech ? [24] : []).concat([6, 12, 11, 24, 28, 13, 12, 36]);
    widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    ws.addRow(heads);
    ws.getRow(1).height = 22;
    ws.getRow(1).eachCell(c => {
      c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } };
      c.alignment = { vertical: 'middle' };
    });
    tickets.forEach((t, i) => {
      const row = (withTech ? [t.tech || ''] : []).concat([i + 1, utcDate(t.date), cap(DIAS[dObj(t.date).getDay()]), (CAT[t.category] || CAT.varios).long, t.merchant || '', t.cif || '', t.amount, t.note || '']);
      const r = ws.addRow(row);
      const o = withTech ? 1 : 0;
      r.getCell(2 + o).numFmt = 'dd/mm/yyyy';
      r.getCell(7 + o).numFmt = EUR_FMT;
      r.eachCell({ includeEmpty: true }, c => { c.border = { bottom: thin }; c.font = { size: 10 }; });
      if (i % 2) r.eachCell({ includeEmpty: true }, c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F8F6' } }; });
    });
    const last = tickets.length + 1;
    const o = withTech ? 1 : 0;
    const colL = String.fromCharCode(65 + 6 + o);
    const tr = ws.addRow([]);
    tr.getCell(6 + o).value = 'TOTAL';
    tr.getCell(7 + o).value = { formula: 'SUM(' + colL + '2:' + colL + Math.max(2, last) + ')', result: r2(tickets.reduce((a, t) => a + t.amount, 0)) };
    tr.getCell(7 + o).numFmt = EUR_FMT;
    [6 + o, 7 + o].forEach(ci => { const c = tr.getCell(ci); c.font = { bold: true, size: 11 }; c.border = { top: { style: 'medium', color: { argb: GREEN } } }; });
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    ws.pageSetup = { orientation: 'portrait', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  }

  async function buildExcel(data) {
    const ExcelJS = root.ExcelJS;
    const wb = new ExcelJS.Workbook();
    wb.creator = data.name || ''; wb.title = 'Gastos ' + monthLabel(data.month); wb.created = new Date();
    const tickets = sortTickets(data.tickets);
    fillTemplateSheet(wb.addWorksheet('Hoja1', { properties: { tabColor: { argb: GREEN } } }), data.name, data.month, tickets);
    fillDetailSheet(wb.addWorksheet('Detalle'), tickets, false);
    // Marca para que la app del responsable pueda leer este archivo
    const meta = wb.addWorksheet('_app', { state: 'veryHidden' });
    meta.getCell('A1').value = APP_MARK; meta.getCell('A2').value = data.name || ''; meta.getCell('A3').value = data.month;
    return wb.xlsx.writeBuffer();
  }

  async function buildTeamExcel(data) {
    const ExcelJS = root.ExcelJS;
    const wb = new ExcelJS.Workbook();
    wb.title = 'Gastos del equipo ' + monthLabel(data.month); wb.created = new Date();
    // Resumen: un técnico por fila, una columna por concepto
    const ws = wb.addWorksheet('Resumen', { properties: { tabColor: { argb: GREEN } } });
    ws.getCell('A1').value = 'Gastos del equipo · ' + monthLabel(data.month);
    ws.getCell('A1').font = { bold: true, size: 14, color: { argb: GREEN } };
    const heads = ['Técnico', 'Tickets'].concat(CATS.map(c => c.long), ['Total']);
    ws.getRow(3).values = heads;
    ws.getRow(3).eachCell(c => { c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } }; c.alignment = { wrapText: true, vertical: 'middle' }; });
    ws.getRow(3).height = 30;
    [26, 9].concat(CATS.map(() => 14), [14]).forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    data.techs.forEach(t => {
      const tt = totals(t.tickets);
      const r = ws.addRow([t.name, tt.n].concat(CATS.map(c => tt.by[c.k].sum), [tt.sum]));
      for (let i = 3; i <= heads.length; i++) r.getCell(i).numFmt = EUR_FMT;
      r.eachCell({ includeEmpty: true }, c => { c.border = { bottom: thin }; });
      r.getCell(heads.length).font = { bold: true };
    });
    const n = data.techs.length;
    const tr = ws.addRow(['TOTAL']);
    for (let i = 2; i <= heads.length; i++) {
      const col = ws.getColumn(i).letter;
      let res = 0; data.techs.forEach((t, j) => { const v = ws.getCell(col + (4 + j)).value; res += +v || 0; });
      tr.getCell(i).value = { formula: 'SUM(' + col + '4:' + col + (3 + Math.max(1, n)) + ')', result: r2(res) };
      if (i > 2) tr.getCell(i).numFmt = EUR_FMT;
    }
    tr.eachCell({ includeEmpty: true }, c => { c.font = { bold: true }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN_SOFT } }; c.border = { top: { style: 'medium', color: { argb: GREEN } } }; });
    // Detalle conjunto
    const all = [];
    data.techs.forEach(t => t.tickets.forEach(x => all.push(Object.assign({ tech: t.name }, x))));
    fillDetailSheet(wb.addWorksheet('Detalle'), all.sort((a, b) => (a.tech.localeCompare(b.tech) || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))), true);
    // Una hoja por técnico con el formato de la plantilla
    const used = new Set(['Resumen', 'Detalle']);
    data.techs.forEach(t => {
      let nm = String(t.name || 'Técnico').replace(/[\\\/\?\*\[\]:]/g, ' ').slice(0, 28).trim() || 'Técnico';
      let k = nm, i = 2; while (used.has(k)) k = nm.slice(0, 26) + ' ' + (i++);
      used.add(k);
      fillTemplateSheet(wb.addWorksheet(k), t.name, data.month, sortTickets(t.tickets));
    });
    return wb.xlsx.writeBuffer();
  }

  // Lee el Excel que envía un técnico (generado por esta misma app)
  async function parseTechExcel(buf) {
    const ExcelJS = root.ExcelJS;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const meta = wb.getWorksheet('_app');
    const det = wb.getWorksheet('Detalle');
    if (!meta || meta.getCell('A1').value !== APP_MARK || !det) throw new Error('Este Excel no lo ha generado la app de gastos.');
    const name = String(meta.getCell('A2').value || '').trim() || 'Sin nombre';
    const month = String(meta.getCell('A3').value || '').trim();
    if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('No se reconoce el mes del archivo.');
    const longToKey = {}; CATS.forEach(c => { longToKey[c.long] = c.k; });
    const tickets = [];
    det.eachRow((row, i) => {
      if (i === 1) return;
      const f = row.getCell(2).value, amt = row.getCell(7).value;
      if (!f || amt == null || typeof amt === 'object') return;
      let iso;
      if (f instanceof Date) iso = f.getUTCFullYear() + '-' + String(f.getUTCMonth() + 1).padStart(2, '0') + '-' + String(f.getUTCDate()).padStart(2, '0');
      else { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(String(f)); if (!m) return; iso = m[3] + '-' + m[2] + '-' + m[1]; }
      tickets.push({ date: iso, amount: +amt, category: longToKey[String(row.getCell(4).value)] || 'varios', merchant: String(row.getCell(5).value || ''), cif: String(row.getCell(6).value || ''), note: String(row.getCell(8).value || '') });
    });
    return { name, month, tickets };
  }

  /* ============ PDF ============ */
  const C = { ink: [22, 32, 28], ink2: [74, 85, 80], muted: [122, 133, 128], line: [227, 230, 225], green: [14, 107, 85], soft: [226, 240, 234], bg: [247, 248, 246] };
  const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

  function pdfHeader(doc, title, sub, right1, right2) {
    const W = doc.internal.pageSize.getWidth();
    doc.setFillColor(...C.green); doc.rect(0, 0, W, 36, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(19); doc.text(title, 16, 17);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(11.5); doc.text(sub, 16, 26);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5); if (right1) doc.text(right1, W - 16, 17, { align: 'right' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); if (right2) doc.text(right2, W - 16, 26, { align: 'right' });
  }
  function kpis(doc, y, items) {
    const W = doc.internal.pageSize.getWidth(); const gap = 5; const w = (W - 32 - gap * (items.length - 1)) / items.length;
    items.forEach((it, i) => {
      const x = 16 + i * (w + gap);
      doc.setFillColor(...(i === 0 ? C.soft : C.bg)); doc.roundedRect(x, y, w, 22, 3, 3, 'F');
      doc.setTextColor(...C.muted); doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.text(it[0].toUpperCase(), x + 5, y + 7.5);
      doc.setTextColor(...(i === 0 ? C.green : C.ink)); doc.setFont('helvetica', 'bold'); doc.setFontSize(i === 0 ? 17 : 15); doc.text(String(it[1]), x + 5, y + 17);
    });
    return y + 22;
  }
  function h2(doc, y, txt) {
    doc.setTextColor(...C.ink); doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text(txt, 16, y);
    return y + 4;
  }
  function footers(doc, left) {
    const n = doc.getNumberOfPages(); const W = doc.internal.pageSize.getWidth(); const H = doc.internal.pageSize.getHeight();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i);
      doc.setDrawColor(...C.line); doc.setLineWidth(0.3); doc.line(16, H - 13, W - 16, H - 13);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...C.muted);
      doc.text(left, 16, H - 8);
      doc.text('Página ' + i + ' de ' + n, W - 16, H - 8, { align: 'right' });
    }
  }
  function catSummaryTable(doc, y, tt) {
    const rows = CATS.filter(c => tt.by[c.k].n).map(c => [c.label, String(tt.by[c.k].n), '', eur(tt.by[c.k].sum)]);
    const keys = CATS.filter(c => tt.by[c.k].n).map(c => c.k);
    doc.autoTable({
      startY: y, margin: { left: 16, right: 16 }, theme: 'plain',
      head: [['Concepto', 'Tickets', '', 'Importe']], body: rows,
      foot: [['Total', String(tt.n), '', eur(tt.sum)]],
      styles: { font: 'helvetica', fontSize: 10, textColor: C.ink, cellPadding: { top: 2.6, bottom: 2.6, left: 2, right: 2 } },
      headStyles: { textColor: C.muted, fontStyle: 'bold', fontSize: 8.5 },
      footStyles: { fontStyle: 'bold', fontSize: 11, textColor: C.ink },
      columnStyles: { 0: { cellWidth: 52, cellPadding: { top: 2.6, bottom: 2.6, left: 8, right: 2 } }, 1: { halign: 'center', cellWidth: 20 }, 3: { halign: 'right', cellWidth: 34, fontStyle: 'bold' } },
      didParseCell: h => { if (h.section === 'head' && (h.column.index === 3)) h.cell.styles.halign = 'right'; if (h.section === 'head' && h.column.index === 1) h.cell.styles.halign = 'center'; if (h.section === 'foot') { if (h.column.index === 3) h.cell.styles.halign = 'right'; if (h.column.index === 1) h.cell.styles.halign = 'center'; } },
      willDrawCell: h => { if (h.section === 'body') { doc.setDrawColor(...C.line); doc.setLineWidth(0.25); doc.line(h.cell.x, h.cell.y + h.cell.height, h.cell.x + h.cell.width, h.cell.y + h.cell.height); } if (h.section === 'foot') { doc.setDrawColor(...C.ink); doc.setLineWidth(0.5); doc.line(h.cell.x, h.cell.y, h.cell.x + h.cell.width, h.cell.y); } },
      didDrawCell: h => {
        if (h.section !== 'body') return;
        const c = CAT[keys[h.row.index]];
        if (h.column.index === 0) { doc.setFillColor(...hex(c.color)); doc.roundedRect(h.cell.x + 2, h.cell.y + h.cell.height / 2 - 1.6, 3.2, 3.2, 0.8, 0.8, 'F'); }
        if (h.column.index === 2) {
          const frac = tt.sum ? tt.by[c.k].sum / tt.sum : 0; const bw = h.cell.width - 6;
          doc.setFillColor(...C.bg); doc.roundedRect(h.cell.x + 3, h.cell.y + h.cell.height / 2 - 1.5, bw, 3, 1.5, 1.5, 'F');
          if (frac > 0) { doc.setFillColor(...hex(c.color)); doc.roundedRect(h.cell.x + 3, h.cell.y + h.cell.height / 2 - 1.5, Math.max(3, bw * frac), 3, 1.5, 1.5, 'F'); }
          doc.setFontSize(8); doc.setTextColor(...C.muted); doc.setFont('helvetica', 'normal');
        }
      },
      didDrawPage: () => {},
    });
    // sangría del texto de la primera columna para dejar sitio al color
    return doc.lastAutoTable.finalY;
  }

  async function buildPdf(data) {
    const { jsPDF } = root.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
    const tickets = sortTickets(data.tickets);
    const tt = totals(tickets);
    pdfHeader(doc, 'Hoja de gastos', monthLabel(data.month), data.name || '', data.company || '');
    let y = kpis(doc, 44, [['Total del mes', eur(tt.sum)], ['Tickets', tt.n], ['Días con gastos', tt.days]]);
    y = h2(doc, y + 11, 'Resumen por concepto');
    y = catSummaryTable(doc, y, tt);
    y = h2(doc, y + 11, 'Detalle de tickets');
    const hasPhoto = tickets.map(t => (t.pages || 0) > 0);
    doc.autoTable({
      startY: y, margin: { left: 16, right: 16, bottom: 18 }, theme: 'plain',
      head: [['Nº', 'Fecha', 'Concepto', 'Comercio / comentario', 'Importe']],
      body: tickets.map((t, i) => [String(i + 1), fmtDate(t.date).slice(0, 5) + ' ' + DIAS[dObj(t.date).getDay()].slice(0, 3), (CAT[t.category] || CAT.varios).label, [t.merchant, t.note].filter(Boolean).join(' — ') || '—', eur(t.amount)]),
      foot: [['', '', '', 'Total', eur(tt.sum)]],
      styles: { font: 'helvetica', fontSize: 9.2, textColor: C.ink, cellPadding: { top: 2.2, bottom: 2.2, left: 2, right: 2 }, overflow: 'linebreak' },
      headStyles: { textColor: [255, 255, 255], fillColor: C.green, fontStyle: 'bold', fontSize: 8.5 },
      footStyles: { fontStyle: 'bold', fontSize: 10.5, fillColor: C.soft, textColor: C.ink },
      alternateRowStyles: { fillColor: C.bg },
      columnStyles: { 0: { cellWidth: 11, halign: 'center', textColor: C.muted }, 1: { cellWidth: 22 }, 2: { cellWidth: 34 }, 4: { cellWidth: 26, halign: 'right', fontStyle: 'bold' } },
      didParseCell: h => { if ((h.section === 'head' || h.section === 'foot') && h.column.index === 4) h.cell.styles.halign = 'right'; if (h.section === 'foot' && h.column.index === 3) h.cell.styles.halign = 'right'; if (h.section === 'head' && h.column.index === 0) h.cell.styles.halign = 'center'; },
      didDrawCell: h => { if (h.section === 'body' && h.column.index === 2) { const c = CAT[tickets[h.row.index].category] || CAT.varios; doc.setFillColor(...hex(c.color)); doc.rect(h.cell.x, h.cell.y + 1.2, 0.9, h.cell.height - 2.4, 'F'); } },
    });
    y = doc.lastAutoTable.finalY;
    const missing = tickets.filter(t => !t.pages).length;
    if (missing) {
      if (y + 12 > H - 18) { doc.addPage(); y = 20; }
      doc.setFont('helvetica', 'italic'); doc.setFontSize(8.5); doc.setTextColor(...C.muted);
      doc.text(missing === 1 ? '1 gasto sin foto del ticket.' : missing + ' gastos sin foto del ticket.', 16, y + 7);
    }

    // Justificantes: fotos de los tickets, 3 por fila, 2 filas por página
    const withPhotos = tickets.map((t, i) => ({ t, i })).filter(x => x.t.pages > 0);
    if (withPhotos.length && data.getPhoto) {
      const cols = 3, rows = 2, gap = 6, top = 46, capH = 11;
      const cw = (W - 32 - gap * (cols - 1)) / cols, ch = (H - top - 20 - gap * (rows - 1)) / rows;
      let slot = cols * rows;
      const pagesList = [];
      withPhotos.forEach(x => { for (let p = 0; p < x.t.pages; p++) pagesList.push({ t: x.t, i: x.i, p }); });
      for (const it of pagesList) {
        if (slot >= cols * rows) {
          doc.addPage(); slot = 0;
          pdfHeader(doc, 'Justificantes', monthLabel(data.month), data.name || '', withPhotos.length + (withPhotos.length === 1 ? ' ticket' : ' tickets'));
        }
        const cx = 16 + (slot % cols) * (cw + gap), cy = top + Math.floor(slot / cols) * (ch + gap);
        doc.setFillColor(...C.bg); doc.roundedRect(cx, cy, cw, ch, 2.5, 2.5, 'F');
        const img = await data.getPhoto(it.t.id, it.p);
        if (img) {
          const aw = cw - 6, ah = ch - capH - 6;
          const sc = Math.min(aw / img.w, ah / img.h);
          const iw = img.w * sc, ih = img.h * sc;
          const ix = cx + (cw - iw) / 2, iy = cy + 3 + (ah - ih) / 2;
          doc.addImage(img.bytes, 'JPEG', ix, iy, iw, ih, undefined, 'FAST');
          doc.setDrawColor(...C.line); doc.setLineWidth(0.2); doc.rect(ix, iy, iw, ih);
        }
        // Pie de foto
        const c = CAT[it.t.category] || CAT.varios;
        doc.setFillColor(...C.green); doc.circle(cx + 6.5, cy + ch - 6, 3.6, 'F');
        doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5);
        doc.text(String(it.i + 1), cx + 6.5, cy + ch - 4.9, { align: 'center' });
        doc.setTextColor(...C.ink); doc.setFontSize(8.5);
        doc.text(eur(it.t.amount), cx + cw - 3, cy + ch - 6.8, { align: 'right' });
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...C.muted);
        const lbl = fmtDate(it.t.date).slice(0, 5) + ' · ' + (it.t.merchant || c.label) + (it.t.pages > 1 ? ' (' + (it.p + 1) + '/' + it.t.pages + ')' : '');
        doc.text(doc.splitTextToSize(lbl, cw - 30)[0], cx + 12, cy + ch - 4.9);
        slot++;
      }
    }
    footers(doc, 'Hoja de gastos · ' + (data.name || '') + ' · ' + monthLabel(data.month) + ' · generada el ' + fmtDate(isoToday()));
    return doc.output('arraybuffer');
  }

  async function buildTeamPdf(data) {
    const { jsPDF } = root.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const all = []; data.techs.forEach(t => t.tickets.forEach(x => all.push(x)));
    const tt = totals(all);
    pdfHeader(doc, 'Gastos del equipo', monthLabel(data.month), data.company || '', data.techs.length + (data.techs.length === 1 ? ' técnico' : ' técnicos'));
    let y = kpis(doc, 44, [['Total del equipo', eur(tt.sum)], ['Tickets', tt.n], ['Técnicos', data.techs.length]]);
    y = h2(doc, y + 11, 'Por técnico');
    const short = { comidas: 'Comidas', parking: 'Parking', peajes: 'Peajes', gasoil: 'Gasoil', hotel: 'Hotel', varios: 'Varios' };
    doc.autoTable({
      startY: y, margin: { left: 16, right: 16 }, theme: 'plain',
      head: [['Técnico'].concat(CATS.map(c => short[c.k]), ['Total'])],
      body: data.techs.map(t => { const x = totals(t.tickets); return [t.name].concat(CATS.map(c => x.by[c.k].sum ? eur(x.by[c.k].sum) : '—'), [eur(x.sum)]); }),
      foot: [['Total'].concat(CATS.map(c => tt.by[c.k].sum ? eur(tt.by[c.k].sum) : '—'), [eur(tt.sum)])],
      styles: { font: 'helvetica', fontSize: 8.6, textColor: C.ink, cellPadding: { top: 2.4, bottom: 2.4, left: 1.6, right: 1.6 }, halign: 'right' },
      headStyles: { textColor: [255, 255, 255], fillColor: C.green, fontStyle: 'bold', fontSize: 8 },
      footStyles: { fontStyle: 'bold', fillColor: C.soft },
      alternateRowStyles: { fillColor: C.bg },
      columnStyles: { 0: { halign: 'left', cellWidth: 38, fontStyle: 'bold' }, 7: { fontStyle: 'bold' } },
      didParseCell: h => { if (h.column.index === 0) h.cell.styles.halign = 'left'; },
    });
    y = h2(doc, doc.lastAutoTable.finalY + 11, 'Resumen por concepto');
    catSummaryTable(doc, y, tt);
    // Detalle por técnico
    data.techs.forEach(t => {
      doc.addPage();
      const x = totals(t.tickets);
      pdfHeader(doc, t.name, monthLabel(data.month), eur(x.sum), x.n + (x.n === 1 ? ' ticket' : ' tickets'));
      const ts = sortTickets(t.tickets);
      doc.autoTable({
        startY: 46, margin: { left: 16, right: 16, bottom: 18 }, theme: 'plain',
        head: [['Nº', 'Fecha', 'Concepto', 'Comercio / comentario', 'Importe']],
        body: ts.map((k, i) => [String(i + 1), fmtDate(k.date).slice(0, 5), (CAT[k.category] || CAT.varios).label, [k.merchant, k.note].filter(Boolean).join(' — ') || '—', eur(k.amount)]),
        foot: [['', '', '', 'Total', eur(x.sum)]],
        styles: { font: 'helvetica', fontSize: 9, textColor: C.ink, cellPadding: { top: 2.1, bottom: 2.1, left: 2, right: 2 } },
        headStyles: { textColor: [255, 255, 255], fillColor: C.green, fontStyle: 'bold', fontSize: 8.5 },
        footStyles: { fontStyle: 'bold', fillColor: C.soft },
        alternateRowStyles: { fillColor: C.bg },
        columnStyles: { 0: { cellWidth: 11, halign: 'center', textColor: C.muted }, 1: { cellWidth: 16 }, 2: { cellWidth: 34 }, 4: { cellWidth: 26, halign: 'right', fontStyle: 'bold' } },
        didParseCell: h => { if ((h.section === 'head' || h.section === 'foot') && (h.column.index === 4 || (h.section === 'foot' && h.column.index === 3))) h.cell.styles.halign = 'right'; },
      });
    });
    footers(doc, 'Gastos del equipo · ' + monthLabel(data.month) + ' · generado el ' + fmtDate(isoToday()));
    return doc.output('arraybuffer');
  }

  function isoToday() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  const api = { CATS, CAT, MESES, DIAS, monthLabel, daysIn, fmtDate, eur, totals, sortTickets, fileBase, buildExcel, buildTeamExcel, parseTechExcel, buildPdf, buildTeamPdf, isoToday };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Reports = api;
})(typeof window !== 'undefined' ? window : globalThis);
