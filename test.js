// Self-check, run with: node test.js [design file]. After changing a script or style, run node test.js --stamp
const fs = require('fs'), assert = require('assert');
// Browsers cache each file separately, so index.html must name the current version of all of them.
const read = f => fs.readFileSync(__dirname + '/' + f, 'utf8').replace(/\r/g, '');
const v = require('crypto').createHash('sha1').update(['materials.js', 'designs.js', 'sim.js', 'main.js', 'style.css'].map(read).join()).digest('hex').slice(0, 8);
if (process.argv[2] === '--stamp') { fs.writeFileSync(__dirname + '/index.html', read('index.html').replace(/\?v=\w+/g, '?v=' + v)); process.exit(); }
assert((read('index.html').match(/\?v=\w+/g) || []).every(q => q === '?v=' + v), 'files changed: run node test.js --stamp');
const file = process.argv[2] && fs.readFileSync(process.argv[2], 'utf8');
const src = ['materials.js', 'sim.js', 'designs.js'].map(f => fs.readFileSync(__dirname + '/' + f, 'utf8')).join('\n');
new Function('assert', 'file', src + `
const grid = (w, h, cell, fn) => { const data = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = fn(x, y); return { kind: 'projectile', name: 'test', speed: 500, w, h, cell, data }; };
const run = (o, steps) => { build({ target: 'plate', rot: 0, angle: 0, aim: 0, budget: 4000, ...o }); while (S.flight > 0) advance(1e-6, 5);
  let hot = 0, gas = 0; const ev = []; for (let i = 0; i < steps; i++) { step(); hot = Math.max(hot, S.tmax); gas = Math.max(gas, S.P.B.subarray(0, S.n).filter(b => b > .5).length); ev.push(...S.events.splice(0)); }
  for (const a of S.list) for (let i = 0; i < S.n; i++) if (!Number.isFinite(a[i])) throw new Error('NaN'); return { hot, ev, gas }; };

const he = grid(60, 24, .004, (x, y) => x > 52 && y > 9 && y < 14 ? MAT.fuze_inertia : x > 3 && x < 53 && y > 3 && y < 20 ? MAT.comp_b : MAT.steel_mild);
const back = parseDesigns(serializeDesigns([he])).designs[0];
assert.deepStrictEqual([back.w, back.h, back.cell, [...back.data]], [he.w, he.h, he.cell, [...he.data]], 'round trip');
for (const bad of ['{', '{}', '{"format":"armor-simulator/designs","version":1,"designs":[{"def":{"art":{"w":2,"h":2,"cell":1,"data":{"$bytes":"AAA="}}}}]}']) assert.throws(() => parseDesigns(bad));
const odd = JSON.parse(serializeDesigns([he])); odd.designs[0].materials[MAT.comp_b] = 'super_explosive_x';
assert.match(parseDesigns(JSON.stringify(odd)).notices[0], /Comp B/);

const boom = run({ shell: he, speed: 300, thickness: .05 }, 900);
assert(boom.ev.length && boom.gas > 100, 'fuze must set off the filler');
const rod = run({ shell: grid(150, 12, .002, () => MAT.tungsten), speed: 1600, thickness: .08 }, 900);
assert(rod.hot > 1780, 'fast tungsten must melt steel');
console.log('ok', boom, rod);
// A shot that misses everything keeps flying: nothing solid is lost past the grid.
build({ shell: grid(40, 10, .002, () => MAT.steel_mild), target: 'plate', rot: 0, angle: 0, aim: 0, speed: 900, thickness: .005, budget: 3000 });
const total = S.n; while (S.flight > 0) advance(1e-6, 5);
for (let i = 0; i < 6000; i++) step();
assert.strictEqual(S.n + S.farN, total, 'solids must not vanish'); assert(S.farN > 100);
assert(S.far[0] > S.nx * S.dx || S.farN < total);

// A shell placed above and turned to face down hits the side of the plate; turned away it misses and keeps flying.
const shot = { shell: grid(40, 10, .002, () => MAT.steel_mild), target: 'plate', angle: 0, aim: 0, speed: 900, thickness: .05, budget: 3000, pose: { x: 1.025, y: -3, tx: 1, ty: .5 } };
build({ ...shot, rot: 90 }); assert(S.flight > 2 && S.flight < 4); while (S.flight > 0) advance(1e-6, 5);
for (let i = 0; i < 300; i++) step();
let vy = 0, k = 0; for (let i = 0; i < S.n; i++) if (S.P.m[i] === MAT.steel_mild) { vy += S.P.vy[i]; k++; }
assert(vy / k < 600, 'the plate must slow a downward shot, now ' + vy / k);
build({ ...shot, rot: -90 }); assert(S.flight === Infinity); for (let i = 0; i < 50; i++) advance(1e-6, 5); assert(S.steps === 0 && S.P.y[0] + S.oy < -3);

// Letting untouched particles sleep must not change the outcome.
const deep = sleep => {
  build({ shell: grid(150, 12, .002, () => MAT.tungsten), target: 'plate', rot: 0, angle: 0, aim: 0, speed: 1600, thickness: .08, budget: 6000 });
  while (S.flight > 0) advance(1e-6, 5);
  if (!sleep) S.awake = S.n;
  const all = S.n; let asleep = 0; for (let i = 0; i < 500; i++) { step(); asleep = Math.max(asleep, S.n - S.awake); }
  assert.strictEqual(S.n + S.farN, all); assert(!sleep || asleep > 500);
  let x = 0, k = 0; for (let i = 0; i < S.awake; i++) if (S.P.m[i] === MAT.tungsten) { x += S.P.x[i]; k++; }
  return x / k;
};
assert(Math.abs(deep(true) - deep(false)) < .01, 'sleeping changes the result');

// The clock follows the asked speed exactly, even below one step per frame.
build({ shell: he, target: 'plate', rot: 0, angle: 0, aim: 0, speed: 300, thickness: .05, budget: 3000 }); while (S.flight > 0) advance(1e-6, 5);
const t1 = S.t; for (let i = 0; i < 200; i++) advance(S.dt0 * .3, 1e3);
assert(Math.abs((S.t - t1) / (60 * S.dt0) - 1) < .1, 'speed must be exact');
buildFor({ shell: he, target: 'plate', rot: 0, angle: 0, aim: 0, speed: 300, thickness: .05, budget: 40000, ns: 250, rate: 1 });
assert(S.n < 8000, 'fast speeds must lower the detail');

// Every built-in pairing builds within budget, with the shell thick enough to simulate.
const lib = builtins();
for (const shell of lib.filter(d => d.kind === 'projectile')) for (const t of lib.filter(d => d.kind === 'target')) {
  build({ shell, target: 'x', targetDesign: t, speed: shell.speed, rot: 0, angle: 0, aim: t.aim, thickness: .1, budget: 12000 });
  const c = shell.w * shell.cell / S.h; assert(S.n < 52000 && S.n > S.shellN + 300, shell.name + ' / ' + t.name + ' ' + S.n + ' ' + S.shellN); assert(c >= 8, 'coarse ' + shell.name);
}
if (file) {
  const d = parseDesigns(file).designs[0]; console.log(d.name, d.w, d.h, d.speed);
  build({ shell: d, target: 'plate', speed: d.speed, rot: 0, angle: 0, aim: 0, thickness: .1, budget: 40000 });
  while (S.flight > 0) advance(1e-5, 5);
  const t0 = performance.now(); for (let i = 1; i <= 1600; i++) { step(); const e = S.events.splice(0); if (e.length || i % 200 === 0) console.log(i, (S.t * 1e3).toFixed(3) + 'ms', e.join(), 'n', S.n, 'gas', S.P.B.subarray(0, S.n).filter(b => b > .5).length, 'vmax', S.vmax | 0, 'T', S.tmax | 0); }
  console.log('ms/step', (performance.now() - t0) / 1600, 'grid', S.nx, S.ny);
}`)(assert, file);
