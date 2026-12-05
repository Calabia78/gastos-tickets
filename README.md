# Gastos de trabajo

App Android para escanear los tickets de trabajo (gasolina, peajes, parking, hoteles, comidas…)
y generar a fin de mes la hoja de gastos para administración.

- El escáner recorta el ticket y el móvil lee el importe, la fecha, el comercio y el concepto (sin conexión).
- A fin de mes genera un **PDF** (resumen, detalle y fotos de los tickets) y el **Excel** con la plantilla de administración, y los comparte por WhatsApp o correo.
- El responsable puede juntar los Excel de sus técnicos en la pestaña *Equipo*.
- Los datos se guardan únicamente en el móvil de cada persona.

Estructura:

- `src/`: la aplicación (`app.js` interfaz, `parser.js` lectura de tickets, `reports.js` Excel y PDF).
- `android/`: envoltorio Android (Capacitor).
- `scripts/test-parser.mjs`: pruebas de la lectura de tickets (`npm test`).
- `.github/workflows/build.yml`: compila y firma la APK y la publica como *release* cuando sube la versión de `package.json` (debe coincidir con `APP_VERSION` en `src/app.js`).
