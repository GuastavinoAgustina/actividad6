// Descarga batimetría de GMRT (Global Multi-Resolution Topography) alrededor de la inmersión
// y genera robot3d/terrain.js para la vista 3D.
//
// Uso:  node scripts/batimetria_gmrt.js
//
// Fuente: Ryan, W.B.F. et al. (2009), Global Multi-Resolution Topography synthesis,
// Geochem. Geophys. Geosyst., 10, Q03014, doi:10.1029/2008GC002332. https://www.gmrt.org
const fs = require('fs');
const path = require('path');

const GRIDS = [
  // nombre, caja [oeste, este, sur, norte], resolución pedida, factor de submuestreo
  { name: 'entorno', box: [-54.45, -54.36, -37.645, -37.575], res: 'max', every: 1 },
  { name: 'canon', box: [-54.65, -54.15, -37.8, -37.4], res: 'high', every: 4 },
];

function url([w, e, s, n], res) {
  return `https://www.gmrt.org/services/GridServer?minlongitude=${w}&maxlongitude=${e}` +
    `&minlatitude=${s}&maxlatitude=${n}&format=esriascii&resolution=${res}&layer=topo`;
}

function parseAsc(text) {
  const lines = text.trim().split(/\r?\n/);
  const h = {};
  for (let i = 0; i < 6; i++) { const [k, v] = lines[i].trim().split(/\s+/); h[k.toLowerCase()] = +v; }
  const rows = lines.slice(6).map(r => r.trim().split(/\s+/).map(Number));
  return { h, rows };
}

// Promedio por bloques de every×every celdas (ignora celdas sin dato)
function downsample({ h, rows }, every) {
  if (every === 1) return { h, rows };
  const nr = Math.floor(h.nrows / every), nc = Math.floor(h.ncols / every);
  const out = [];
  for (let r = 0; r < nr; r++) {
    const row = [];
    for (let c = 0; c < nc; c++) {
      let s = 0, k = 0;
      for (let a = 0; a < every; a++) for (let b = 0; b < every; b++) {
        const v = rows[r * every + a][c * every + b];
        if (v !== h.nodata_value) { s += v; k++; }
      }
      row.push(k ? s / k : h.nodata_value);
    }
    out.push(row);
  }
  // la esquina inferior izquierda se mantiene; las filas sobrantes se descartan arriba (norte)
  const dropped = h.nrows - nr * every;
  return {
    h: { ...h, ncols: nc, nrows: nr, cellsize: h.cellsize * every, yllcorner: h.yllcorner + dropped * h.cellsize },
    rows: out.slice(0),
  };
}

(async () => {
  const out = {};
  for (const g of GRIDS) {
    process.stdout.write(`Descargando ${g.name}… `);
    const res = await fetch(url(g.box, g.res));
    if (!res.ok) throw new Error(`GMRT respondió ${res.status}`);
    const grid = downsample(parseAsc(await res.text()), g.every);
    const { h, rows } = grid;
    // Guardamos profundidad positiva en decímetros, fila 0 = sur (y creciente)
    const z = [];
    for (let r = h.nrows - 1; r >= 0; r--) for (const v of rows[r]) z.push(v === h.nodata_value ? null : Math.round(-v * 10));
    out[g.name] = { ncols: h.ncols, nrows: h.nrows, xll: h.xllcorner, yll: h.yllcorner, cell: h.cellsize, dz: z };
    console.log(`${h.ncols}×${h.nrows} celdas de ${(h.cellsize * 111000 * 0.79).toFixed(0)}–${(h.cellsize * 111000).toFixed(0)} m`);
  }
  const file = path.join(__dirname, '..', 'robot3d', 'terrain.js');
  fs.writeFileSync(file,
    '// Batimetría GMRT (https://www.gmrt.org) generada con scripts/batimetria_gmrt.js\n' +
    '// Profundidades en decímetros (positivas hacia abajo); fila 0 = borde sur; centros de celda.\n' +
    'window.TERRAIN = ' + JSON.stringify(out) + ';\n');
  console.log('Escrito', file);
})().catch(e => { console.error(e); process.exit(1); });
