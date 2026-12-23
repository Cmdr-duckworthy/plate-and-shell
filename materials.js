'use strict';
// Shared by the page, the worker and the test: material numbers and the design file format.
// rho kg/m3, c bulk sound speed m/s, g shear/bulk ratio, Y yield Pa, B hardening Pa, ef fracture strain,
// spall tensile limit Pa, Tm melt K, cp J/kgK, L latent heat J/kg, k relative conductivity, fr friction of rubble.
// Explosives add e J/kg, D burn speed m/s, Ti ignition K. A fuze also ignites on sharp deceleration.
const MATS = [
  null,
  { id: 'steel_mild', name: 'Mild steel', rho: 7850, c: 4500, g: .5, Y: 3.5e8, B: 3e8, ef: .4, spall: 1.6e9, Tm: 1800, cp: 480, L: 2.5e5, k: 1, fr: .3, col: '#6f717c' },
  { id: 'steel_rha', name: 'Armor steel (RHA)', rho: 7850, c: 4500, g: .5, Y: 9e8, B: 4e8, ef: .28, spall: 1.8e9, Tm: 1780, cp: 480, L: 2.5e5, k: 1, fr: .3, col: '#525e7e' },
  { id: 'steel_hha', name: 'Hard steel (HHA)', rho: 7850, c: 4500, g: .5, Y: 1.5e9, B: 4e8, ef: .13, spall: 1.7e9, Tm: 1760, cp: 480, L: 2.5e5, k: 1, fr: .3, col: '#414e70' },
  { id: 'copper', name: 'Copper', rho: 8930, c: 3900, g: .35, Y: 1.5e8, B: 2.5e8, ef: 1.6, spall: 1.3e9, Tm: 1357, cp: 385, L: 2e5, k: 3, fr: .2, col: '#a9714c' },
  { id: 'aluminium', name: 'Aluminium', rho: 2700, c: 5200, g: .35, Y: 3e8, B: 1.5e8, ef: .28, spall: 7e8, Tm: 900, cp: 900, L: 4e5, k: 2.5, fr: .25, col: '#93a1ab' },
  { id: 'tungsten', name: 'Tungsten alloy', rho: 17600, c: 4000, g: .5, Y: 1.4e9, B: 3e8, ef: .3, spall: 2e9, Tm: 2800, cp: 140, L: 1.9e5, k: 2, fr: .3, col: '#8a8696' },
  { id: 'glass', name: 'Glass', rho: 2500, c: 4500, g: .6, Y: 9e8, B: 0, ef: .02, spall: 1.5e8, Tm: 1700, cp: 840, L: 3e5, k: .1, fr: .6, dust: 1, col: '#6d9ea6' },
  { id: 'concrete', name: 'Concrete', rho: 2400, c: 3300, g: .6, Y: 6e7, B: 0, ef: .05, spall: 1.2e7, Tm: 1800, cp: 900, L: 4e5, k: .1, fr: .8, dust: 1, col: '#7b7972' },
  { id: 'comp_b', name: 'Comp B explosive', rho: 1700, c: 2700, g: .3, Y: 4e7, B: 0, ef: .4, spall: 3e7, Tm: 1e5, cp: 1100, L: 0, k: .1, fr: .3, e: 5.2e6, D: 7900, Ti: 700, col: '#9a9150' },
  { id: 'propellant', name: 'Propellant', rho: 1550, c: 2300, g: .3, Y: 3e7, B: 0, ef: .5, spall: 3e7, Tm: 1e5, cp: 1300, L: 0, k: .1, fr: .3, e: 3.2e6, D: 1500, Ti: 550, col: '#66764f' },
  { id: 'primer_poly', name: 'Primer', rho: 1500, c: 2300, g: .3, Y: 3e7, B: 0, ef: .5, spall: 3e7, Tm: 1e5, cp: 1200, L: 0, k: .1, fr: .3, e: 2e6, D: 5000, Ti: 500, col: '#8c4f4c' },
  { id: 'anfo', name: 'ANFO explosive', rho: 850, c: 1900, g: .3, Y: 1e7, B: 0, ef: .5, spall: 1e7, Tm: 1e5, cp: 1400, L: 0, k: .1, fr: .3, e: 3.7e6, D: 4500, Ti: 600, col: '#b0a37e' },
  { id: 'fuze_inertia', name: 'Inertia fuze', rho: 3500, c: 3300, g: .4, Y: 2e8, B: 0, ef: .6, spall: 6e8, Tm: 1e5, cp: 600, L: 0, k: .5, fr: .3, e: 2.5e6, D: 6000, Ti: 600, fuze: 1, col: '#5a9795' },
  { id: 'lead', name: 'Lead', rho: 11340, c: 2000, g: .2, Y: 2e7, B: 2e7, ef: 2.5, spall: 3e8, Tm: 600, cp: 130, L: 2.3e4, k: 1, fr: .2, col: '#666a78' },
  { id: 'wood', name: 'Wood', rho: 650, c: 3000, g: .3, Y: 4e7, B: 0, ef: .12, spall: 6e7, Tm: 1e5, cp: 1700, L: 0, k: .1, fr: .4, col: '#8a6a45' },
  { id: 'rubber', name: 'Rubber', rho: 1150, c: 1500, g: .15, Y: 1.5e7, B: 0, ef: 2.5, spall: 2e7, Tm: 1e5, cp: 1900, L: 0, k: .1, fr: .5, col: '#484a53' },
  { id: 'gel', name: 'Dummy gel', rho: 1060, c: 1500, g: .15, Y: 2e5, B: 0, ef: 1.2, spall: 5e6, Tm: 1e5, cp: 3500, L: 0, k: .1, fr: .1, col: '#a98a72' },
  { id: 'bone', name: 'Dummy bone', rho: 1900, c: 3000, g: .4, Y: 1.2e8, B: 0, ef: .03, spall: 8e7, Tm: 1e5, cp: 1300, L: 0, k: .1, fr: .4, col: '#d0c8b2' },
];
const MAT = Object.fromEntries(MATS.map((m, i) => [m ? m.id : 'empty', i]));

const FALLBACK = [
  [/fuze|fuse|detonator/, 'fuze_inertia'], [/primer|igniter/, 'primer_poly'], [/propel|powder|cordite/, 'propellant'],
  [/anfo/, 'anfo'], [/explos|comp_|tnt|rdx|hmx|petn|octol|amatol|torpex|c4|semtex/, 'comp_b'],
  [/tungsten|carbide|uranium|\bdu\b|tantalum/, 'tungsten'], [/hard|hha|face/, 'steel_hha'], [/rha|armou?r/, 'steel_rha'],
  [/steel|iron/, 'steel_mild'], [/\blead\b/, 'lead'], [/copper|brass|bronze|gold/, 'copper'], [/alumin(i)?um|titanium|magnes/, 'aluminium'],
  [/wood|timber|plywood/, 'wood'], [/rubber|plastic|poly|foam/, 'rubber'], [/bone|skull/, 'bone'], [/gel|flesh|muscle|skin|organ|tissue|brain/, 'gel'],
  [/glass|ceramic|alumina/, 'glass'], [/concrete|brick|stone|rock|sand/, 'concrete'],
];

const text = (v, max, dflt) => typeof v === 'string' && v.trim() ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : dflt;
const num = (v, lo, hi, dflt) => Number.isFinite(v) && v >= lo && v <= hi ? v : dflt;

function crop(d) {
  let x0 = d.w, x1 = -1, y0 = d.h, y1 = -1;
  for (let y = 0, i = 0; y < d.h; y++) for (let x = 0; x < d.w; x++, i++) if (d.data[i]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1, data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) data.set(d.data.subarray((y + y0) * d.w + x0, (y + y0) * d.w + x0 + w), y * w);
  return { ...d, w, h, data };
}

// Returns { designs, notices }. Throws an Error with a readable message on a bad file.
function parseDesigns(source) {
  let file;
  try { file = JSON.parse(source); } catch { throw new Error('This file is not valid JSON.'); }
  if (!file || file.format !== 'armor-simulator/designs') throw new Error('This is not an Armor Sandbox design file.');
  if (file.version !== 1) throw new Error('This design file uses a version that is not supported.');
  if (!Array.isArray(file.designs) || !file.designs.length || file.designs.length > 100) throw new Error('The file needs between 1 and 100 designs.');
  const notices = new Set();
  const designs = file.designs.map((entry, n) => {
    const def = entry && entry.def, art = def && def.art, label = `Design ${n + 1}`;
    if (!art) throw new Error(`${label} has no cell art, so it cannot be imported.`);
    const { w, h, cell } = art;
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > 8192 || h > 8192 || w * h > 16e6) throw new Error(`${label} has an invalid grid size.`);
    if (num(cell, 1e-5, 1, 0) === 0) throw new Error(`${label} has an invalid cell size.`);
    let bytes;
    try { bytes = atob(art.data.$bytes); } catch { throw new Error(`${label} has unreadable cell data.`); }
    if (bytes.length !== w * h) throw new Error(`${label} has ${bytes.length} cells, but its grid needs ${w * h}.`);
    const names = entry.materials && typeof entry.materials === 'object' ? entry.materials : {}, map = new Int16Array(256).fill(-1);
    map[0] = 0;
    const data = new Uint8Array(w * h);
    for (let i = 0; i < data.length; i++) {
      const id = bytes.charCodeAt(i);
      if (map[id] < 0) {
        const name = text(Object.hasOwn(names, id) ? names[id] : '', 40, `material ${id}`);
        map[id] = Object.hasOwn(MAT, name) ? MAT[name] : 0;
        if (!map[id]) {
          const hit = FALLBACK.find(([re]) => re.test(name.toLowerCase()));
          map[id] = MAT[hit ? hit[1] : 'steel_mild'];
          notices.add(`"${name}" is treated as ${MATS[map[id]].name}.`);
        }
      }
      data[i] = map[id];
    }
    const d = crop({ kind: entry.kind === 'projectile' ? 'projectile' : 'target', name: text(def.name, 60, label), speed: num(def.defaultSpeed, 1, 5000, 800), cell, w, h, data });
    if (!d) throw new Error(`${label} is empty.`);
    return d;
  });
  return { designs, notices: [...notices] };
}

function serializeDesigns(designs) {
  return JSON.stringify({
    format: 'armor-simulator/designs', version: 1, designs: designs.map(d => {
      let s = '';
      for (let i = 0; i < d.data.length; i += 8192) s += String.fromCharCode.apply(null, d.data.subarray(i, i + 8192));
      const materials = {};
      for (const m of new Set(d.data)) if (m) materials[m] = MATS[m].id;
      return {
        kind: d.kind, materials, def: {
          name: d.name, family: 'pixels', defaultSpeed: d.speed, params: { caliber: d.h * d.cell, length: d.w * d.cell },
          art: { w: d.w, h: d.h, cell: d.cell, data: { $bytes: btoa(s) } },
        },
      };
    }),
  });
}
