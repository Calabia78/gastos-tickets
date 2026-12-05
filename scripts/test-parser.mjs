// Pruebas de la lectura de tickets con tickets de ejemplo (texto como lo da ML Kit).
// Cada renglón puede tener columnas separadas por " | ": se convierten en
// bloques distintos a la misma altura, como ocurre con tickets reales.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../src/parser.js');

function ocr(ticket) {
  const blocks = [];
  ticket.trim().split('\n').forEach((row, i) => {
    const cols = row.split(' | ');
    cols.forEach((c, j) => {
      const left = j === 0 ? 10 : 300 + j * 40;
      const top = 20 + i * 30 + (j ? 3 : 0); // ligera desalineación
      blocks.push({ text: c.trim(), lines: [{ text: c.trim(), boundingBox: { left, right: left + c.length * 9, top, bottom: top + 22 } }] });
    });
  });
  // ML Kit no siempre devuelve los bloques en orden: los barajamos
  blocks.sort((a, b) => (a.text.length * 7) % 5 - (b.text.length * 7) % 5);
  return { text: ticket, blocks };
}

const TODAY = new Date(2026, 11, 5);
const cases = [
  {
    name: 'Gasolinera',
    t: `REPSOL
E.S. ERANDIO
CIF: B-48123456
FACTURA SIMPLIFICADA
FECHA: 03/12/2026 | HORA: 08:12
SURTIDOR 4 DIESEL E+
LITROS | 38,52
PRECIO €/L | 1,559
IMPORTE | 60,05
BASE IMPONIBLE | 49,63
IVA 21% | 10,42
TOTAL | 60,05
TARJETA VISA | 60,05`,
    exp: { amount: 60.05, date: '2026-12-03', category: 'gasoil', merchant: 'Repsol', cif: 'B48123456' },
  },
  {
    name: 'Restaurante con efectivo y cambio',
    t: `ASADOR TXOKO
C/ Mayor 12 - 48001 Bilbao
NIF B95111222
Mesa 4 | Camarero: Ana
2 MENU DEL DIA | 28,00
1 CAFE | 1,80
1 AGUA | 2,00
BASE | 29,09
IVA 10% | 2,91
TOTAL EUR | 31,80
ENTREGADO | 50,00
CAMBIO | 18,20
Fecha 02-12-26 14:35
GRACIAS POR SU VISITA`,
    exp: { amount: 31.8, date: '2026-12-02', category: 'comidas', merchant: 'Asador Txoko', cif: 'B95111222' },
  },
  {
    name: 'Peaje',
    t: `BIDEGI
AP-1 AUTOPISTA
PLAZA DE PEAJE ARRASATE
CATEGORIA 1 VEHICULO LIGERO
01/12/2026 17:02
IMPORTE: 4,35 €
PAGO CON TARJETA`,
    exp: { amount: 4.35, date: '2026-12-01', category: 'peajes', merchant: 'Bidegi' },
  },
  {
    name: 'Hotel con varios importes',
    t: `HOTEL EL MIRADOR
Avda. del Puerto 3, 15960 Ribeira
CIF A15999888
Factura Nº 2026/1234
Fecha: 28/11/2026
HABITACION DOBLE USO IND. 2 NOCHES | 140,00
DESAYUNO | 18,00
TASA TURISTICA | 2,00
Base imponible | 145,45
IVA 10% | 14,55
TOTAL (IVA incluido) | 160,00`,
    exp: { amount: 160, date: '2026-11-28', category: 'hotel', merchant: 'Hotel El Mirador', cif: 'A15999888' },
  },
  {
    name: 'Parking, TOTAL en renglón aparte',
    t: `APARCAMIENTO INDAUTXU
Entrada 04/12/2026 09:10
Salida 04/12/2026 12:40
Tiempo estancia 3h 30m
TOTAL
7,85
I.V.A. incluido`,
    exp: { amount: 7.85, date: '2026-12-04', category: 'parking' },
  },
  {
    name: 'Lavadero sin etiquetas',
    t: `TUNEL DE LAVADO EL ROBLE
PROGRAMA 3 SUPER
5 dic 2026
9,50`,
    exp: { amount: 9.5, date: '2026-12-05', category: 'parking' },
  },
  {
    name: 'Ticket con errores de lectura (O por 0)',
    t: `BAR LA ESQUINA
2 CAÑA | 4,4O
1 PINTXO | 2,5O
T0TAL A PAGAR | 6,9O
29/11/26`,
    exp: { amount: 6.9, date: '2026-11-29', category: 'comidas', merchant: 'Bar La Esquina' },
  },
  {
    name: 'Fecha futura no válida, otra sí',
    t: `FERRETERIA GOIKOA
Ref 31/12/2099
TORNILLERIA | 12,30
TOTAL | 12,30
Fecha 30.11.2026`,
    exp: { amount: 12.3, date: '2026-11-30', category: 'varios' },
  },
];

let fail = 0;
for (const c of cases) {
  const r = P.parse(ocr(c.t), TODAY);
  const errs = [];
  for (const k of Object.keys(c.exp)) if (r[k] !== c.exp[k]) errs.push(`${k}: esperado ${JSON.stringify(c.exp[k])}, obtenido ${JSON.stringify(r[k])}`);
  if (errs.length) { fail++; console.log('✗ ' + c.name + '\n   ' + errs.join('\n   ') + '\n   candidatos: ' + r.candidates.join(', ')); }
  else console.log('✓ ' + c.name + ' (' + r.candidates.join(', ') + ')');
}
// Sin posiciones (solo texto)
const plain = P.parse({ text: 'CAFETERIA SOL\nTOTAL 3,20\n01/12/2026' }, TODAY);
if (plain.amount !== 3.2 || plain.date !== '2026-12-01') { fail++; console.log('✗ solo texto', plain); } else console.log('✓ Solo texto');
console.log(fail ? `\n${fail} fallos` : '\nTodo correcto');
process.exit(fail ? 1 : 0);
