// Comprueba que los Excel generados no llevan valores inválidos (NaN, undefined),
// que hacen que Excel diga que el archivo está dañado, y que se pueden volver a leer.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
globalThis.ExcelJS = require('exceljs');
const JSZip = require('jszip');
const R = require('../src/reports.js');

const tickets = [
  { date: '2026-12-01', amount: 4.35, category: 'peajes', merchant: 'Bidegi', pages: 0 },
  { date: '2026-12-02', amount: 31.8, category: 'comidas', merchant: 'Asador', note: 'Cliente', pages: 0 },
  { date: '2026-12-02', amount: 2.5, category: 'comidas', merchant: 'Bar', pages: 0 },
];
let fail = 0;
async function check(name, buf) {
  const zip = await JSZip.loadAsync(buf);
  for (const f of Object.keys(zip.files)) {
    if (!f.endsWith('.xml')) continue;
    const x = await zip.file(f).async('string');
    if (/>(NaN|undefined|Infinity|null)</.test(x)) { fail++; console.log('✗ ' + name + ': valor inválido en ' + f); }
  }
}
const one = await R.buildExcel({ name: 'Prueba', month: '2026-12', tickets });
await check('técnico', one);
await check('técnico vacío', await R.buildExcel({ name: 'Prueba', month: '2026-12', tickets: [] }));
await check('equipo', await R.buildTeamExcel({ month: '2026-12', techs: [{ name: 'A', tickets }, { name: 'B', tickets: [] }] }));
const back = await R.parseTechExcel(one);
if (back.tickets.length !== 3 || back.tickets[0].date !== '2026-12-01' || back.name !== 'Prueba') { fail++; console.log('✗ lectura del Excel', back); }
console.log(fail ? fail + ' fallos' : '✓ Excel correctos');
process.exit(fail ? 1 : 0);
