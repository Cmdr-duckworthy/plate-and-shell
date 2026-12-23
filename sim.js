'use strict';
// 2D MLS-MPM in a worker. SI units, y down. Stress is rate-form elastoplastic (von Mises, thermal softening, damage).
if (typeof importScripts === 'function') importScripts('materials.js');

const BLAST = .4;      // shortcut: share of explosive energy kept, so gas sound speed does not shrink the timestep; raise with a faster solver
const HEAT = 2.5;      // plastic work to heat gain, above the real 0.9 because coarse cells smear out thin hot shear bands
const GAM = 2.2;       // gas exponent of dense detonation products
const MAXFX = 3000, STRIDE = 5;
const SOLID = 0, GAS = 1, SPARK = 2, SMOKE = 3;

let S = null;          // current scene

// Turn a cell design into particle sites at spacing h, local coordinates centred on the design.
function sample(d, h) {
  const s = h / d.cell, W = Math.max(1, Math.round(d.w / s)), H = Math.max(1, Math.round(d.h / s)), out = new Uint8Array(W * H), cnt = new Uint16Array(MATS.length);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x0 = Math.floor(i * d.w / W), x1 = Math.max(x0 + 1, Math.floor((i + 1) * d.w / W));
    const y0 = Math.floor(j * d.h / H), y1 = Math.max(y0 + 1, Math.floor((j + 1) * d.h / H));
    cnt.fill(0);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) cnt[d.data[y * d.w + x]]++;
    let best = 0;
    if (cnt[MAT.fuze_inertia]) best = MAT.fuze_inertia;
    else if (cnt[MAT.primer_poly]) best = MAT.primer_poly;
    else {
      for (let m = 1; m < cnt.length; m++) if (cnt[m] > (best ? cnt[best] : 0)) best = m;
      if (cnt[0] > .7 * (x1 - x0) * (y1 - y0)) best = 0;
    }
    out[j * W + i] = best;
  }
  // Keep metal walls at least two particles thick.
  const metal = m => m && !MATS[m].e, src = out.slice(), at = (i, j) => i >= 0 && j >= 0 && i < W && j < H ? src[j * W + i] : 0;
  const put = (i, j, m) => { if (i >= 0 && j >= 0 && i < W && j < H && !metal(out[j * W + i]) && !MATS[out[j * W + i]]?.fuze && out[j * W + i] !== MAT.primer_poly) out[j * W + i] = m; };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const m = at(i, j);
    if (!metal(m)) continue;
    if (!metal(at(i - 1, j)) && !metal(at(i + 1, j))) put(i + (i < W - 1 ? 1 : -1), j, m);
    if (!metal(at(i, j - 1)) && !metal(at(i, j + 1))) put(i, j + (j < H / 2 ? 1 : -1), m);
  }
  // Each connected fuze is its own trigger.
  const grp = new Int8Array(W * H).fill(-1);
  let groups = 0;
  for (let a = 0; a < out.length; a++) if (out[a] && MATS[out[a]].fuze && grp[a] < 0 && groups < 100) {
    const stack = [a]; grp[a] = groups;
    while (stack.length) {
      const b = stack.pop(), x = b % W;
      for (const c of [x ? b - 1 : -1, x < W - 1 ? b + 1 : -1, b - W, b + W]) if (c >= 0 && c < out.length && grp[c] < 0 && out[c] && MATS[out[c]].fuze) { grp[c] = groups; stack.push(c); }
    }
    groups++;
  }
  const pts = [];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (out[j * W + i]) pts.push([(i + .5 - W / 2) * h, (j + .5 - H / 2) * h, out[j * W + i], grp[j * W + i]]);
  return { pts, groups };
}

const filled = d => { let n = 0; for (const c of d.data) if (c) n++; return n * d.cell * d.cell; };

function targetSlabs(o, cal) {
  const t = o.thickness, high = Math.max(4 * cal, 4 * t);
  if (o.target === 'spaced') { const gap = Math.max(1.5 * cal, t); return [{ x: 0, t: t * .35, m: MAT.steel_hha, high }, { x: t * .35 + gap, t, m: MAT.steel_rha, high }]; }
  return [{ x: 0, t, m: o.target === 'concrete' ? MAT.concrete : MAT.steel_rha, high }];
}

function build(o) {
  const shell = o.shell, custom = o.targetDesign, cal = shell.h * shell.cell, slabs = custom ? [] : targetSlabs(o, cal);
  const area = filled(shell) + (custom ? filled(custom) : slabs.reduce((a, s) => a + s.t * s.high, 0));
  const h = Math.sqrt(area / o.budget), dx = 2 * h;
  const shot = sample(shell, h), tgt = custom ? sample(custom, h) : { pts: [], groups: 0 };
  for (const s of slabs) {
    const nx = Math.max(2, Math.round(s.t / h)), ny = Math.round(s.high / h);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) tgt.pts.push([s.x + (i + .5) * h, (j + .5 - ny / 2) * h, s.m, -1]);
  }
  let hi = 0, lo = Infinity, front = 0;
  for (const p of tgt.pts) { hi = Math.max(hi, Math.abs(p[1])); front = Math.min(front, p[0]); }
  const a = o.angle * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), clamp = hi - 2 * dx;
  for (const p of tgt.pts) { p[4] = Math.abs(p[1]) > clamp ? 1 : 0; const x = p[0] - front, y = p[1]; p[0] = x * ca - y * sa; p[1] = x * sa + y * ca; }
  // Put the shell so its closest row sits one short flight away from the target.
  const nose = new Map(), row = y => Math.round(y / dx);
  for (const p of shot.pts) nose.set(row(p[1]), Math.max(nose.get(row(p[1])) ?? -Infinity, p[0]));
  for (const p of tgt.pts) for (let r = row(p[1]) - 1; r <= row(p[1]) + 1; r++) if (nose.has(r)) lo = Math.min(lo, p[0] - nose.get(r));
  if (lo === Infinity) lo = 0;
  const flight = Math.max(.15 * shell.w * shell.cell, .4 * cal), shift = lo - flight;
  for (const p of shot.pts) p[0] += shift;

  const all = shot.pts.concat(tgt.pts), n = all.length;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of all) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  const box = [x0, y0, x1, y1];
  let mar = .7 * Math.max(x1 - x0, y1 - y0);
  while ((x1 - x0 + 2 * mar) * (y1 - y0 + 2 * mar) / dx / dx > 3.2e5 && mar > 8 * dx) mar *= .9;
  const ox = x0 - mar, oy = y0 - mar, nx = Math.ceil((x1 - x0 + 2 * mar) / dx) + 3, ny = Math.ceil((y1 - y0 + 2 * mar) / dx) + 3;

  // Soften all elastic stiffness by one factor. Yield keeps its real value, so penetration still scales with rho v^2 / Y.
  const cs = Math.min(1, Math.max(1500, 1.3 * o.speed) / 4500);
  const f = () => new Float32Array(n);
  const P = { x: f(), y: f(), vx: f(), vy: f(), c0: f(), c1: f(), c2: f(), c3: f(), sx: f(), sy: f(), sxy: f(), pr: f(), J: f(), H: f(), ep: f(), D: f(), B: f(), r: f(), m: new Uint8Array(n), fix: new Uint8Array(n), g: new Int8Array(n), hot: new Uint8Array(n) };
  // Weak spots a few cells wide make cracks start in places and leave chunks, not dust.
  const weak = Float32Array.from({ length: 4096 }, () => .5 + Math.random()), spot = (x, y) => weak[(Math.floor(x / dx / 3) * 37 + Math.floor(y / dx / 3) * 101) & 4095];
  all.forEach((p, i) => {
    P.x[i] = p[0] - ox; P.y[i] = p[1] - oy; P.J[i] = 1; P.H[i] = 300; P.m[i] = p[2]; P.fix[i] = p[4] || 0;
    P.r[i] = spot(p[0], p[1]) * (.8 + .4 * Math.random());
    P.g[i] = p[3] < 0 ? -1 : i < shot.pts.length ? p[3] : p[3] + shot.groups;
    if (i < shot.pts.length) P.vx[i] = o.speed;
  });
  const groups = Math.min(127, shot.groups + tgt.groups);
  S = {
    P, list: Object.values(P), n, shellN: shot.pts.length, h, dx, nx, ny, ox, oy, cs, box, V0: h * h, G: new Float32Array(nx * ny * 4), fire: new Uint8Array(nx * ny),
    speed: o.speed, flight: Math.max(0, flight - 2.2 * dx), t: 0, steps: 0, cmax: 5200 * cs * 1.3, vmax: o.speed, dt0: 0,
    fuzes: Array.from({ length: groups }, (_, k) => ({ ref: k < shot.groups ? o.speed : 0, fired: false })), fuzeV: new Float64Array(groups), fuzeN: new Float64Array(groups),
    events: [], fx: [], cost: 0, tmax: 300,
  };
  S.dt0 = S.dt = .32 * dx / (S.cmax + S.vmax);
  S.mat = MATS.map(m => m && ({ ...m, K: m.rho * (m.c * cs) ** 2, G: m.g * m.rho * (m.c * cs) ** 2, cn: m.c * cs, mass: m.rho * h * h, P0: m.e ? (GAM - 1) * m.rho * m.e * BLAST : 0, Dn: (m.D || 0) * cs }));
}

function kill(i) { const l = --S.n; if (i !== l) for (const a of S.list) a[i] = a[l]; }
function addFx(kind, x, y, vx, vy, T, life, size) { if (S.fx.length < MAXFX) S.fx.push({ kind, x, y, vx, vy, T, life, age: 0, size }); }

function step() {
  const { P, G, fire, nx, ny, dx, V0, mat, fuzes, fuzeV, fuzeN } = S, inv = 1 / dx, inv4 = 4 * inv * inv;
  const { x: X, y: Y, vx: VX, vy: VY, c0, c1, c2, c3, sx, sy, sxy, pr, J, H, ep, D, B, r: R, m: M, fix, g: FG, hot } = P;
  const dt = S.dt = Math.min(S.dt * 1.1, .32 * dx / (S.cmax + S.vmax)), stress = -dt * V0 * inv4;
  G.fill(0); fire.fill(0);

  for (let i = 0; i < S.n; i++) {
    const gx = X[i] * inv, gy = Y[i] * inv, bx = gx - .5 | 0, by = gy - .5 | 0, fx = gx - bx, fy = gy - by, mt = mat[M[i]];
    const w0 = .5 * (1.5 - fx) * (1.5 - fx), w1 = .75 - (fx - 1) * (fx - 1), w2 = .5 * (fx - .5) * (fx - .5);
    const ma = fix[i] ? mt.mass * 30 : mt.mass, s = stress * J[i], p = pr[i];
    const a00 = s * (sx[i] - p) + ma * c0[i], a01 = s * sxy[i] + ma * c1[i], a10 = s * sxy[i] + ma * c2[i], a11 = s * (sy[i] - p) + ma * c3[i];
    const d0 = -fx * dx, mvx = ma * VX[i], mvy = ma * VY[i], mh = ma * H[i];
    for (let j = 0; j < 3; j++) {
      const wy = j === 0 ? .5 * (1.5 - fy) * (1.5 - fy) : j === 1 ? .75 - (fy - 1) * (fy - 1) : .5 * (fy - .5) * (fy - .5), dy = (j - fy) * dx;
      let k = ((by + j) * nx + bx) * 4, px = mvx + a01 * dy + a00 * d0, py = mvy + a11 * dy + a10 * d0, w = w0 * wy;
      G[k] += w * ma; G[k + 1] += w * px; G[k + 2] += w * py; G[k + 3] += w * mh;
      px += a00 * dx; py += a10 * dx; w = w1 * wy; k += 4;
      G[k] += w * ma; G[k + 1] += w * px; G[k + 2] += w * py; G[k + 3] += w * mh;
      px += a00 * dx; py += a10 * dx; w = w2 * wy; k += 4;
      G[k] += w * ma; G[k + 1] += w * px; G[k + 2] += w * py; G[k + 3] += w * mh;
    }
    if (B[i] > .5 && J[i] < 8) fire[(gy | 0) * nx + (gx | 0)] = 1;
  }
  for (let k = 0; k < G.length; k += 4) if (G[k] > 0) { const q = 1 / G[k]; G[k + 1] *= q; G[k + 2] *= q; G[k + 3] *= q; }

  let vmax = 0, cmax = 5200 * S.cs * 1.3, tmax = 300;
  const cool = dt / (4000 * S.dt0), cond = dt / (900 * S.dt0), xmax = (nx - 3) * dx, ymax = (ny - 3) * dx, area = 1 / (dx * dx), sparkP = .012 * dt / S.dt0;
  fuzeV.fill(0); fuzeN.fill(0);

  for (let i = 0; i < S.n; i++) {
    const gx = X[i] * inv, gy = Y[i] * inv, bx = gx - .5 | 0, by = gy - .5 | 0, fx = gx - bx, fy = gy - by, mt = mat[M[i]];
    const w0 = .5 * (1.5 - fx) * (1.5 - fx), w1 = .75 - (fx - 1) * (fx - 1), w2 = .5 * (fx - .5) * (fx - .5);
    let u = 0, v = 0, a = 0, b = 0, c = 0, d = 0, Tg = 0, mg = 0;
    for (let j = 0; j < 3; j++) {
      const wy = j === 0 ? .5 * (1.5 - fy) * (1.5 - fy) : j === 1 ? .75 - (fy - 1) * (fy - 1) : .5 * (fy - .5) * (fy - .5), dy = j - fy;
      const k = ((by + j) * nx + bx) * 4;
      const u0 = w0 * G[k + 1], u1 = w1 * G[k + 5], u2 = w2 * G[k + 9], v0 = w0 * G[k + 2], v1 = w1 * G[k + 6], v2 = w2 * G[k + 10];
      const us = (u0 + u1 + u2) * wy, vs = (v0 + v1 + v2) * wy;
      u += us; v += vs; b += us * dy; d += vs * dy;
      a += wy * (u1 + 2 * u2); c += wy * (v1 + 2 * v2);
      Tg += wy * (w0 * G[k + 3] + w1 * G[k + 7] + w2 * G[k + 11]);
      mg += wy * (w0 * G[k] + w1 * G[k + 4] + w2 * G[k + 8]);
    }
    a = (a - fx * u) * 4 * inv; c = (c - fx * v) * 4 * inv; b *= 4 * inv; d *= 4 * inv;

    let T = H[i] + (Tg - H[i]) * Math.min(.5, cond * mt.k);
    const open = Math.max(0, 1 - mg * area / mt.rho);
    T -= (T - 300) * cool * (.1 + open);
    const div = a + d;
    let jn = J[i] * (1 + dt * div), p, q = 0;

    if (B[i] > 0) { // burning or burnt: expanding gas
      if (B[i] < 1) { B[i] = Math.min(1, B[i] + dt * mt.Dn * inv); T = Math.max(T, 1200 + 2600 * B[i]); }
      jn = Math.max(.35, jn);
      T -= T * Math.min(.2, Math.max(-.2, .45 * div * dt));
      p = B[i] * mt.P0 * Math.pow(jn, -GAM);
      if (div < 0) q = -mt.rho / jn * dx * div * 300;
      const cg = Math.sqrt(GAM * p * jn / mt.rho);
      if (cg > cmax) cmax = cg;
      sx[i] = sy[i] = sxy[i] = 0;
      if (jn > 60) { if (Math.random() < .4) addFx(SMOKE, X[i], Y[i], u * .5, v * .5, T, 900 + 900 * Math.random(), 7); kill(i--); continue; }
    } else {
      const lat = mt.L / mt.cp, liquid = T > mt.Tm + lat * .5, eta = 1 / jn - 1;
      p = mt.K * (eta > 0 ? eta * (1 + 1.5 * eta) : eta);
      if (div < 0) { q = -mt.rho * dx * div * (.35 * mt.cn - 1.2 * dx * div); T += -q * div * dt / (mt.rho * mt.cp); }
      if (liquid) {
        sx[i] = sy[i] = sxy[i] = 0; ep[i] = 0; D[i] = 0;
        if (p < -2e7) { p = -2e7; jn = Math.min(jn, 1.03); }
      } else {
        const rot = .5 * (b - c), sh = .5 * (b + c), tr = div / 3, g2 = 2 * mt.G * dt, ox = sx[i], oy = sy[i], oxy = sxy[i];
        let nxx = ox + g2 * (a - tr) + 2 * dt * rot * oxy, nyy = oy + g2 * (d - tr) - 2 * dt * rot * oxy, nxy = oxy + g2 * sh + dt * rot * (oy - ox);
        const th = Math.max(0, 1 - Math.max(0, T - 300) / (mt.Tm - 300)), zz = nxx + nyy;
        let yl = (mt.Y + mt.B * Math.min(1, Math.sqrt(ep[i]))) * (.04 + .96 * th) + (mt.dust ? .6 * Math.max(0, Math.min(p, 4e8)) : 0);
        if (D[i] < 1) yl *= 1 - .5 * D[i] * D[i]; else yl = Math.min(yl, mt.fr * Math.max(0, p));
        const vm = Math.sqrt(1.5 * (nxx * nxx + nyy * nyy + zz * zz + 2 * nxy * nxy));
        if (vm > yl) {
          const s = yl / vm, de = (vm - yl) / (3 * mt.G);
          nxx *= s; nyy *= s; nxy *= s; ep[i] += de;
          T += HEAT * yl * de / (mt.rho * mt.cp);
          if (D[i] < 1) D[i] += de / (mt.ef * R[i] * (1 + 2 * (1 - th)) * (p > 0 ? 1 + Math.min(3, 1.5 * p / mt.Y) : 1));
        }
        const sp = mt.spall * R[i] * (.1 + .9 * th);
        if (p < -sp) { p = -sp; if (D[i] < 1) D[i] += .05 * dt / S.dt0 + .02; }
        if (D[i] >= 1) {
          if (D[i] < 2) { D[i] = 2; if (mt.dust && Math.random() < .12) addFx(SMOKE, X[i], Y[i], u * .6, v * .6, 300, 900 + 1200 * Math.random(), 6); }
          if (p < 0) { p = 0; jn = Math.min(jn, 1.06); }
        }
        sx[i] = nxx; sy[i] = nyy; sxy[i] = nxy;
      }
      jn = jn > .4 ? jn : .4;
      if (mt.e) { // ignition: a neighbouring flame front, or heat
        const f0 = (gy | 0) * nx + (gx | 0);
        if (fire[f0] || fire[f0 - 1] || fire[f0 + 1] || fire[f0 - nx] || fire[f0 + nx]) hot[i] = Math.min(255, hot[i] + Math.max(1, dt * mt.Dn * inv * 100));
        if (hot[i] >= 100 || T > mt.Ti) B[i] = .01;
      } else if (T > 1000 && open > .25 && Math.random() < sparkP) {
        const k = 1 + .5 * Math.random(), z = .15 * Math.hypot(u, v);
        addFx(SPARK, X[i], Y[i], u * k + z * (Math.random() - .5), v * k + z * (Math.random() - .5), Math.min(2600, T + 500), 250 + 500 * Math.random(), 1);
      }
    }
    pr[i] = p + q; J[i] = jn; H[i] = T; if (T > tmax) tmax = T;
    const k = FG[i];
    if (k >= 0 && B[i] === 0) { fuzeV[k] += u; fuzeN[k]++; }
    if (fix[i]) { VX[i] = VY[i] = 0; c0[i] = a * .5; c1[i] = b * .5; c2[i] = c * .5; c3[i] = d * .5; continue; }
    VX[i] = u; VY[i] = v; c0[i] = a; c1[i] = b; c2[i] = c; c3[i] = d;
    X[i] += dt * u; Y[i] += dt * v;
    const sp = u * u + v * v; if (sp > vmax) vmax = sp;
    if (!(X[i] > 2 * dx && X[i] < xmax && Y[i] > 2 * dx && Y[i] < ymax && sp < 1e10)) kill(i--);
  }
  S.vmax = Math.sqrt(vmax); S.cmax = cmax; S.tmax = tmax;

  // Inertia fuzes compare their speed with a 0.2 ms running average.
  for (let k = 0; k < fuzes.length; k++) if (!fuzes[k].fired && fuzeN[k]) {
    const v = fuzeV[k] / fuzeN[k], f = fuzes[k];
    if (Math.abs(f.ref - v) > Math.max(4, .02 * S.speed)) {
      f.fired = true; S.events.push('Fuze fired');
      for (let i = 0; i < S.n; i++) if (FG[i] === k) B[i] = Math.max(B[i], .01);
    } else f.ref += (v - f.ref) * Math.min(1, dt / 2e-4);
  }
  const drag = 1 - .0025 * dt / S.dt0, age = dt / S.dt0;
  // Sparks end when they run into solid matter.
  const inside = f => f.x > 0 && f.y > 0 && f.x < xmax && f.y < ymax && G[((f.y * inv | 0) * nx + (f.x * inv | 0)) * 4] * area > 900;
  S.fx = S.fx.filter(f => (f.age += age) < f.life && !(f.kind === SPARK && f.age > 40 && inside(f)));
  for (const f of S.fx) { f.x += f.vx * dt; f.y += f.vy * dt; f.vx *= drag; f.vy *= drag; if (f.kind === SPARK) f.T -= (f.T - 700) * .0025 * age; }
  S.t += dt; S.steps++;
}

// Advance by sim seconds, but never compute for longer than limit ms so messages keep flowing.
function advance(span, limit) {
  if (S.flight > 0) {
    const d = Math.min(S.flight, Math.max(S.speed * span, S.box[2] * .001 + S.dx * .8));
    for (let i = 0; i < S.shellN; i++) S.P.x[i] += d;
    S.flight = S.flight - d < 1e-9 ? 0 : S.flight - d; S.t += d / S.speed;
    return;
  }
  const end = S.t + span, t0 = performance.now(), s0 = S.steps;
  do step(); while (S.t < end && performance.now() - t0 < limit);
  const ms = (performance.now() - t0) / (S.steps - s0);
  S.cost = S.cost ? S.cost * .95 + ms * .05 : ms;
}

function frame(buf) {
  const need = (S.n + MAXFX * 3) * STRIDE, out = buf && buf.byteLength >= need * 4 ? new Float32Array(buf) : new Float32Array(need);
  const { P, ox, oy } = S;
  let k = 0;
  for (let i = 0; i < S.n; i++) {
    const m = S.mat[P.m[i]], gas = P.B[i] > 0, lat = m.L / m.cp, H = P.H[i];
    out[k++] = P.x[i] + ox; out[k++] = P.y[i] + oy;
    out[k++] = H < m.Tm ? H : Math.max(m.Tm, H - lat);
    out[k++] = P.m[i] + (gas ? 32 * GAS : 0); out[k++] = gas ? Math.sqrt(P.J[i]) : 1 - .4 * Math.min(1, P.D[i]) ** 3;
  }
  for (const f of S.fx) {
    const trail = f.kind === SPARK ? 3 : 1, a = 1 - f.age / f.life;
    for (let q = 0; q < trail; q++) {
      const back = q * S.dt0 * 2.5;
      out[k++] = f.x + ox - f.vx * back; out[k++] = f.y + oy - f.vy * back; out[k++] = f.T;
      out[k++] = 32 * f.kind + a * .99; out[k++] = f.kind === SPARK ? f.size - q * .25 : f.size * (1.6 - a);
    }
  }
  return { type: 'frame', buf: out.buffer, count: k / STRIDE, t: S.t, h: S.h, tmax: S.tmax, cost: S.cost, steps: S.steps, n: S.n, events: S.events.splice(0) };
}

if (typeof importScripts === 'function') onmessage = ({ data: q }) => {
  try {
    if (q.type === 'build') { build(q); const f = frame(); postMessage({ ...f, type: 'built', id: q.id, box: S.box, dt0: S.dt0 }, [f.buf]); }
    else if (q.type === 'advance' && S) { advance(q.steps * S.dt0, q.limit); const f = frame(q.buf); f.id = q.id; postMessage(f, [f.buf]); }
  } catch (e) { postMessage({ type: 'error', message: String(e.message || e) }); }
};
