// Prepara la carpeta www/ que empaqueta la APK: copia la app (src/),
// las librerías de Excel y PDF y la fuente, todo incluido (funciona sin red).
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, rmSync, existsSync, readdirSync } from 'node:fs';

rmSync('www', { recursive: true, force: true });
mkdirSync('www/vendor', { recursive: true });
mkdirSync('www/fonts', { recursive: true });

const copy = (from, to) => {
  if (!existsSync(from)) throw new Error('Falta ' + from);
  copyFileSync(from, to);
};

for (const f of readdirSync('src')) copy('src/' + f, 'www/' + f);

copy('node_modules/exceljs/dist/exceljs.min.js', 'www/vendor/exceljs.min.js');
copy('node_modules/jspdf/dist/jspdf.umd.min.js', 'www/vendor/jspdf.umd.min.js');
copy('node_modules/jspdf-autotable/dist/jspdf.plugin.autotable.min.js', 'www/vendor/jspdf.plugin.autotable.min.js');
copy('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', 'www/fonts/inter.woff2');
copy('node_modules/@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2', 'www/fonts/inter-ext.woff2');

writeFileSync('www/fonts/fonts.css', `
@font-face{font-family:'Inter';font-style:normal;font-weight:100 900;font-display:swap;src:url(inter.woff2) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
@font-face{font-family:'Inter';font-style:normal;font-weight:100 900;font-display:swap;src:url(inter-ext.woff2) format('woff2');unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}
`);

// Comprobación: la versión de la app coincide con package.json
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const app = readFileSync('src/app.js', 'utf8');
const m = /const APP_VERSION\s*=\s*'([^']+)'/.exec(app);
if (!m || m[1] !== pkg.version) throw new Error(`APP_VERSION (${m && m[1]}) no coincide con package.json (${pkg.version})`);
console.log('www/ listo (versión ' + pkg.version + ')');
