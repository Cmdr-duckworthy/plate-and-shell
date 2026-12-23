'use strict';
// Built-in shells and targets, drawn as cells of real materials.
const M = MAT;
function paint(name, speed, thickness, w, h, cell, fn) {
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = fn(x + .5, Math.abs(y + .5 - h / 2), h / 2) || 0;
  return { kind: 'projectile', name, speed, thickness, w, h, cell, data, builtin: true };
}
const ogive = (x, len, nose, r) => x < len - nose ? r : r * Math.sqrt(Math.max(0, 1 - ((x - len + nose) / nose) ** 2));
// Draw shapes in order onto a cell grid; later shapes overwrite, material 0 carves.
function draft(info, w, h, cell, shapes) {
  const data = new Uint8Array(w * h);
  for (const [m, x0, y0, x1, y1, hit] of shapes)
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(h, y1); y++) for (let x = Math.max(0, Math.floor(x0)); x < Math.min(w, x1); x++) if (hit(x + .5, y + .5)) data[y * w + x] = m;
  return { kind: 'target', speed: 800, ...info, w, h, cell, data, builtin: true };
}
const oval = (m, x, y, rx, ry = rx) => [m, x - rx, y - ry, x + rx, y + ry, (a, b) => ((a - x) / rx) ** 2 + ((b - y) / ry) ** 2 <= 1];
const box = (m, x0, y0, x1, y1) => [m, x0, y0, x1, y1, (a, b) => a >= x0 && a < x1 && b >= y0 && b < y1];
const bar = (m, xa, ya, xb, yb, t) => {
  const r = t / 2, dx = xb - xa, dy = yb - ya, L = dx * dx + dy * dy || 1;
  return [m, Math.min(xa, xb) - r, Math.min(ya, yb) - r, Math.max(xa, xb) + r, Math.max(ya, yb) + r, (a, b) => { const k = Math.min(1, Math.max(0, ((a - xa) * dx + (b - ya) * dy) / L)); return Math.hypot(a - xa - k * dx, b - ya - k * dy) <= r; }];
};
const path = (m, t, ...p) => p.slice(1).map((q, i) => bar(m, ...p[i], ...q, t));
const poly = (m, ...p) => {
  const xs = p.map(q => q[0]), ys = p.map(q => q[1]);
  return [m, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (a, b) => {
    let inside = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > b !== p[j][1] > b && a < (p[j][0] - p[i][0]) * (b - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) inside = !inside;
    return inside;
  }];
};
// Seated test dummy facing left, hip at (x, y), s cells per centimetre.
const seated = (x, y, s, fx = -48, fy = 32) => [
  bar(M.gel, x, y, x + 4 * s, y - 42 * s, 20 * s), bar(M.gel, x, y, x - 40 * s, y - 4 * s, 14 * s), bar(M.gel, x - 40 * s, y - 4 * s, x + fx * s, y + fy * s, 10 * s),
  oval(M.gel, x + 1 * s, y - 66 * s, 9 * s, 11 * s), oval(M.bone, x + 1 * s, y - 67 * s, 7.5 * s, 8.5 * s), oval(M.gel, x + 1 * s, y - 67 * s, 6 * s, 7 * s),
  bar(M.bone, x + 5 * s, y, x + 8 * s, y - 50 * s, 3 * s), bar(M.bone, x, y, x - 40 * s, y - 4 * s, 3 * s), bar(M.bone, x - 40 * s, y - 4 * s, x + fx * s, y + (fy - 2) * s, 3 * s),
];

function tank() { // 1 cell = 1 cm, facing left
  const o = 130, at = (...p) => p.map(([x, y]) => [x + o, y]), wheels = [140, 212, 284, 356, 428, 500, 572];
  return draft({ name: 'Tank', aim: -.05 }, 810, 256, .01, [
    ...path(M.steel_mild, 5, ...at([60, 160], [630, 160], [662, 190], [625, 250], [100, 250], [30, 195], [60, 160])),
    poly(M.steel_rha, ...at([25, 150], [80, 105], [645, 105], [665, 180], [110, 190], [45, 180])),
    poly(0, ...at([44, 152], [88, 114], [636, 110], [655, 175], [115, 184], [72, 172])),
    ...wheels.flatMap(x => [oval(M.rubber, x + o, 218, 30), oval(M.steel_mild, x + o, 218, 24), oval(0, x + o, 218, 17), oval(M.steel_mild, x + o, 218, 7), bar(M.steel_mild, x + o - 20, 218, x + o + 20, 218, 5), bar(M.steel_mild, x + o, 198, x + o, 238, 5)]),
    oval(M.steel_mild, 66 + o, 198, 24), oval(0, 66 + o, 198, 15), oval(M.steel_mild, 66 + o, 198, 6), oval(M.steel_mild, 630 + o, 198, 22), oval(0, 630 + o, 198, 14), oval(M.steel_mild, 630 + o, 198, 6),
    poly(M.steel_rha, ...at([215, 45], [400, 38], [470, 60], [465, 106], [225, 106], [190, 80])),
    poly(0, ...at([240, 57], [396, 46], [458, 66], [453, 113], [242, 113], [220, 80])),
    box(M.steel_mild, o + 330, 31, o + 385, 40),
    bar(M.steel_mild, 8, 76, 250 + o, 76, 17), bar(0, 0, 76, 244 + o, 76, 9), box(M.steel_mild, o + 246, 62, o + 292, 91),
    box(M.steel_mild, o + 535, 118, o + 640, 174), box(M.aluminium, o + 542, 124, o + 632, 168), ...[555, 578, 601].map(x => box(0, o + x, 128, o + x + 14, 160)),
    ...[150, 161, 172].flatMap(y => [box(M.copper, o + 440, y, o + 500, y + 8), box(M.propellant, o + 442, y + 2, o + 500, y + 6), box(M.steel_hha, o + 418, y + 1, o + 440, y + 7)]),
    ...seated(200 + o, 170, .85), ...seated(400 + o, 126, .85),
    bar(M.steel_mild, 385 + o, 136, 415 + o, 136, 4),
  ]);
}
function car() { // 1 cell = 5 mm, facing left
  const wheel = x => [oval(0, x, 226, 66), oval(M.rubber, x, 226, 58), oval(0, x, 226, 38), oval(M.aluminium, x, 226, 38), oval(0, x, 226, 31), oval(M.steel_mild, x, 226, 9), bar(M.aluminium, x - 34, 226, x + 34, 226, 6), bar(M.aluminium, x, 192, x, 260, 6)];
  return draft({ name: 'Car', aim: .4 }, 880, 286, .005, [
    ...path(M.steel_mild, 2.4, [28, 218], [14, 205], [16, 160], [50, 136], [250, 116]),
    ...path(M.glass, 4, [250, 116], [365, 36]), ...path(M.steel_mild, 2.4, [365, 36], [420, 26], [580, 28], [640, 42]), ...path(M.glass, 4, [640, 42], [745, 108]),
    ...path(M.steel_mild, 2.4, [745, 108], [850, 118], [866, 160], [862, 212], [840, 220]),
    ...path(M.steel_mild, 2.4, [28, 218], [840, 220]), ...path(M.steel_mild, 2.4, [250, 116], [262, 218]), ...path(M.steel_mild, 2.4, [745, 108], [660, 130], [660, 218]),
    box(M.aluminium, 40, 146, 50, 206), box(M.steel_mild, 75, 146, 205, 206), ...[88, 116, 144, 172].map(x => box(0, x, 152, x + 18, 184)), ...[88, 116, 144, 172].map(x => box(M.aluminium, x, 166, x + 18, 178)),
    ...wheel(155), ...wheel(725),
    ...path(M.rubber, 14, [385, 208], [470, 204], [500, 90]), ...path(M.rubber, 14, [545, 208], [625, 204], [650, 110]),
    ...seated(452, 186, 1.75, -66, 13), bar(M.steel_mild, 270, 140, 330, 150, 5), bar(M.rubber, 322, 126, 344, 172, 7),
  ]);
}
function dummy() { // 1 cell = 4 mm, facing left
  return draft({ name: 'Person (test dummy)', aim: .38 }, 130, 452, .004, [
    oval(M.gel, 62, 34, 25, 31), bar(M.gel, 68, 55, 68, 85, 28), oval(M.gel, 66, 140, 34, 70), oval(M.gel, 70, 212, 33, 34),
    bar(M.gel, 68, 225, 64, 330, 40), bar(M.gel, 64, 330, 70, 428, 28), bar(M.gel, 72, 440, 38, 443, 15),
    oval(M.bone, 63, 29, 21, 23), oval(M.gel, 63, 29, 17, 19), bar(M.bone, 46, 52, 62, 54, 6),
    ...path(M.bone, 9, [76, 54], [80, 100], [84, 150], [78, 210]), ...path(M.bone, 5, [54, 88], [40, 120], [40, 160]),
    oval(M.bone, 72, 214, 15, 14), bar(M.bone, 70, 218, 64, 326, 11), oval(M.bone, 60, 326, 9, 9), bar(M.bone, 66, 335, 71, 432, 9), bar(M.bone, 74, 441, 42, 444, 6),
  ]);
}

const bullet = (name, speed, thickness, len, dia, nose, jacket, core) => paint(name, speed, thickness, len * 5, dia * 5, .0002, (x, y, r) => {
  const o = ogive(x, len * 5, nose * 5, r); return y < o && (y > o - jacket * 5 || x < 3 || x > len * 5 - 8 ? M.copper : core);
});
const missile = (name, speed, thickness, len, dia, fill) => paint(name, speed, thickness, len / 2, dia, .002, (x, y, r) => {
  const L = len / 2, b = dia / 4; // body radius in cells; the grid is twice as tall for the fins
  if (y >= b) return x > 4 && x < 4 + b * 2.4 && y < Math.min(r, b + (4 + b * 2.4 - x) * .8) && M.aluminium;
  return fill(x, y, b, L);
});
const thin = (fine, d) => ({ ...d, fine }); // largest particle spacing in metres that still resolves the liner
const builtins = () => [
  paint('Tungsten long rod', 1600, 80, 300, 20, .001, (x, y, r) => y < ogive(x, 300, 30, r) && M.tungsten),
  paint('88 mm solid AP shot', 800, 90, 250, 88, .001, (x, y, r) => y < ogive(x, 250, 120, r) && (x > 12 && x < 20 && y > r - 4 ? M.copper : M.steel_hha)),
  paint('105 mm HE shell', 480, 30, 380, 105, .001, (x, y, r) => {
    if (x > 330) return y < Math.min(13, (380 - x) * .6 + 3) && (y < 9 ? M.fuze_inertia : M.copper);
    const o = ogive(x, 365, 190, r);
    if (y >= o) return 0;
    if (x > 285 && y < 7) return M.primer_poly;
    return x > 16 && x < 325 && y < o - 13 ? M.comp_b : M.steel_mild;
  }),
  thin(.003, paint('100 mm shaped charge', 250, 120, 420, 100, .001, (x, y, r) => {
    const o = x < 200 ? r : r * Math.max(.3, 1 - (x - 200) / 250);
    if (y >= o) return 0;
    if (y > o - 6 || x < 5 || x > 405) return x < 200 ? M.steel_mild : M.aluminium;
    if (x < 26) return y < 14 ? M.fuze_inertia : M.steel_mild;
    const cone = 95 + y * 2.1; // liner inner face
    return x > 200 ? 0 : x < cone - 8 ? M.comp_b : x < cone ? M.copper : 0;
  })),
  bullet('9 mm pistol bullet', 360, 5, 15, 9, 9, .6, M.lead),
  bullet('7.62 mm rifle bullet', 830, 10, 32, 7.8, 18, .7, M.lead),
  bullet('12.7 mm AP bullet', 890, 20, 58, 13, 30, 1, M.steel_hha),
  paint('Arrow', 60, 5, 760, 30, .001, (x, y) => x > 715 ? y < (760 - x) * .27 && M.steel_hha : y < 5 ? (x > 690 ? M.steel_mild : M.aluminium) : x > 15 && x < 95 && y < Math.min(15, (95 - x) * .5) && M.rubber),
  thin(.004, missile('Anti-tank missile', 280, 200, 1200, 130, (x, y, b, L) => {
    if (x > L - 12) return y < 7 && M.aluminium;
    const o = x > L - 120 ? 6 + (b - 6) * (L - x) / 120 : b;
    if (y >= o) return 0;
    if (y > o - 4) return M.aluminium;
    if (x < 14) return y > 10 && M.steel_mild;
    if (x < 230) return y > 7 && M.propellant;
    if (x < 246) return y < 14 ? M.fuze_inertia : M.steel_mild;
    const cone = 320 + y * 2.1;
    return x < cone - 6 ? x < L - 210 && M.comp_b : x < cone && M.copper;
  })),
  missile('Blast missile', 600, 60, 1800, 180, (x, y, b, L) => {
    const o = ogive(x, L, 200, b);
    if (y >= o) return 0;
    if (x > L - 60) return y < 12 ? M.fuze_inertia : M.aluminium;
    if (x > L - 110 && y < 10) return M.primer_poly;
    if (x < 16) return y > 14 && M.steel_mild;
    if (y > o - 6) return x > 430 ? M.steel_mild : M.aluminium;
    if (x < 400) return y > 10 && M.propellant;
    return x < 430 ? M.steel_mild : M.comp_b;
  }),
  tank(), car(), dummy(),
];
