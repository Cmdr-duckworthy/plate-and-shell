'use strict';
const $ = id => document.getElementById(id), app = $('app'), view = $('view'), edit = $('edit'), panel = $('panel');
const coarse = matchMedia('(pointer: coarse)').matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

let noticeTimer;
const version = document.currentScript.src.split('?')[1] || ''; // passed on so the worker never mixes old and new files
function notice(msg) { $('notice').className = ''; $('notice').textContent = msg; $('notice').hidden = !msg; clearTimeout(noticeTimer); noticeTimer = setTimeout(() => $('notice').hidden = true, 8000); }

/* Designs */

const library = builtins();
const STORE = 'plate-and-shell.designs';
try { const s = localStorage.getItem(STORE); if (s) library.push(...parseDesigns(s).designs); } catch { notice('Saved designs could not be read.'); }
function persist() {
  const own = library.filter(d => !d.builtin);
  try { own.length ? localStorage.setItem(STORE, serializeDesigns(own)) : localStorage.removeItem(STORE); return true; } catch { notice('This browser has no room to save that design. It stays until you close the page, so export it to keep it.'); return false; }
}
const TARGETS = [['plate', 'Flat plate'], ['slope', 'Sloped plate'], ['spaced', 'Spaced armor'], ['concrete', 'Concrete wall']];
function fillLists(pick) {
  const sh = $('shell').value, tg = $('target').value;
  $('shell').replaceChildren(...library.flatMap((d, i) => d.kind === 'projectile' ? [new Option(d.name, i)] : []));
  $('target').replaceChildren(...TARGETS.map(([v, n]) => new Option(n, v)), ...library.flatMap((d, i) => d.kind === 'target' ? [new Option(d.name, i)] : []));
  if (sh) $('shell').value = sh; if (tg) $('target').value = tg;
  if (!$('shell').value) $('shell').selectedIndex = 0; if (!$('target').value) $('target').selectedIndex = 0;
  $('pick').replaceChildren(...library.map((d, i) => new Option(d.name, i)));
  $('pick').value = pick ? library.indexOf(pick) : $('shell').value;
  if (pick) $(pick.kind === 'projectile' ? 'shell' : 'target').value = library.indexOf(pick);
}
const shellNow = () => library[$('shell').value];

async function importFile(file) {
  if (!file) return;
  if (file.size > 40e6) return notice('That file is larger than 40 MB.');
  try {
    const { designs, notices } = parseDesigns(await file.text());
    library.push(...designs);
    fillLists(designs[0]);
    if (designs[0].kind === 'projectile') useShell(); else { pose = null; useTarget(); rebuild(); }
    setTab('range');
    if (persist() || notices.length) notice([`Imported ${designs.map(d => d.name).join(', ')}.`, ...notices].join('\n'));
  } catch (e) { notice(e.message); }
}
function download(d) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([serializeDesigns([crop(d)])], { type: 'application/json' }));
  a.download = (d.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'design') + '.armorsandbox.json';
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
}

/* Simulation link */

const sim = new Worker('sim.js?' + version);
let buildId = 0, state = 'building', waiting = false, spare = null, scene = null, last = null, stepOnce = false, fitNext = true, heat = false;
let ns = 250, speedSet = false, real = 0, lastAt = 0; // cost of one particle step, whether the person chose a speed, and the speed reached
let budget = coarse ? 12000 : 40000;

let pose = null; // where the shell and target were dragged to; null lines them up
function rebuild(refit = true) {
  const d = shellNow(), t = $('target').value;
  state = 'building'; real = 0; fitNext ||= refit;
  sim.postMessage({ type: 'build', id: ++buildId, budget, ns, rate: speedSet ? rate() : 0, shell: d, target: t, targetDesign: library[t], speed: +$('speed').value, pose, rot: +$('rot').value, angle: +$('angle').value, aim: $('aim').value / 100, thickness: $('thickness').value / 1000 });
  buttons();
}
sim.onmessage = ({ data: f }) => {
  if (f.type === 'error') { state = 'ready'; waiting = false; return notice('The simulation stopped: ' + f.message); }
  if (f.type === 'built') {
    if (f.id !== buildId) return;
    scene = f; uploadStill(); state = pendingFire ? 'running' : 'ready'; pendingFire = false; waiting = false;
    if (!speedSet) { $('rate').value = Math.log10(150 * f.dt0); showRate(); }
    if (fitNext) { fitRange(); fitNext = false; }
  } else {
    waiting = false;
    if (f.id !== buildId) return;
    if (f.events.length) notice(f.events[0] + '.');
    if (f.steps > 20) ns = f.cost * 1e6 / f.awake;
    const now = performance.now(), v = (f.t - last.t) / (now - lastAt) * 1000;
    if (last.steps && state === 'running') real = real ? real * .9 + v * .1 : v;
    lastAt = now;
  }
  spare = last && last.buf; last = f; dirty = true; upload(f); buttons(); showStatus();
};
sim.onerror = () => notice('The simulation could not start. Open the site over http, not as a local file.');
let pendingFire = false;

function fire() {
  setTab('range');
  if (state === 'running') state = 'paused';
  else if (state === 'paused') state = 'running';
  else if (state === 'ready') { state = 'running'; if (matchMedia('(max-width: 760px), (max-height: 500px)').matches) shut(true); }
  else pendingFire = true;
  buttons();
}
function reset() {
  setTab('range'); rebuild(false);
}
function buttons() {
  dirty = true;
  const drawn = !!library[$('target').value];
  for (const s of ['', 'N']) { $('aim' + s).disabled = !drawn; $('thickness' + s).disabled = drawn; }
  $('fire').textContent = { running: 'Pause', paused: 'Resume' }[state] || 'Fire';
  $('remove').disabled = library[$('pick').value].builtin;
}
const rate = () => +(10 ** $('rate').value).toPrecision(2);
const showRate = () => { $('rateOut').textContent = rate() + 'x'; };
function tick(dt) {
  if (waiting || !(state === 'running' || stepOnce)) return;
  waiting = true;
  const buf = spare; spare = null;
  sim.postMessage({ type: 'advance', id: buildId, span: stepOnce ? 0 : rate() * dt, limit: 28, buf }, buf ? [buf] : []);
  stepOnce = false;
}
function showStatus() {
  if (tab !== 'range') { $('status').textContent = ed ? `${ed.w} x ${ed.h} cells, ${+(ed.cell * 1000).toFixed(2)} mm each` : ''; return; }
  const hint = state === 'ready' ? '\nDrag the shell or target to move it' : '';
  const held = real && real < .8 * rate();
  const pace = held ? `\nRunning at ${+real.toPrecision(2)}x, limited by this device` : '';
  if (last) $('status').textContent = `${(last.t * 1000).toFixed(3)} ms\nPeak ${Math.round(last.tmax)} K\nGrid ${gridStep() >= 1 ? gridStep() + ' m' : gridStep() * 1000 + ' mm'}\n${last.n} particles` + pace + hint;
}

/* WebGL view */

let gl, maxTex = 4096, prog = {}, vbo, vao, stillVbo, stillVao, field, fieldTex, dirty = true, count = 0;
const cam = { x: 0, y: 0, z: 500 }, ecam = { x: 0, y: 0, z: 4 };
const VS = `#version 300 es
precision highp float; layout(location=0) in vec4 a; layout(location=1) in float s;
uniform vec4 cam; uniform vec2 res; uniform float h; uniform int pass; uniform bool heat; uniform vec3 pal[32];
out vec4 c;
vec3 ramp(float T) { float t = clamp((T - 750.) / 2100., 0., 1.); return vec3(smoothstep(0., .3, t), smoothstep(.12, .75, t) * .95, smoothstep(.5, 1.1, t)) * (.35 + 1.5 * t); }
vec3 scale(float T) { float t = clamp((T - 300.) / 1700., 0., 1.); return clamp(vec3(t * 2.4 - .5, 1.6 * t * t + .12, .62 - abs(t - .2) * 1.3 + max(0., t - .8) * 4.), 0., 1.); }
void main() {
  int kind = int(a.w / 32.); float T = a.z, f = fract(a.w); vec2 p = (a.xy - cam.xy) * cam.z;
  gl_Position = vec4(p.x / res.x * 2. , -p.y / res.y * 2., 0, 1) + vec4(cam.w, 0, 0, 0);
  float px = h * cam.z, size = 0.; c = vec4(0);
  if (pass == 0) { if (kind == 0) { size = max(px * 2.7, 2.2); vec3 b = pal[int(a.w)] * s; c = vec4(heat ? scale(T) : b * (1. - .55 * smoothstep(700., 1300., T)) + ramp(T), 1); } }
  else if (pass == 1) {
    if (kind == 1) { float cold = 1. - smoothstep(900., 1900., T); size = px * s * 4.5; c = vec4(vec3(.30, .245, .19), .24 * cold / (1. + .35 * s)); }
    if (kind == 3) { size = px * s * 2.4; c = vec4(T > 400. ? vec3(.26, .22, .18) : vec3(.4, .39, .37), .15 * f); }
    c.rgb *= c.a;
  } else {
    if (kind == 0 && T > 850. && !heat) { size = max(px * 6., 4.); c = vec4(ramp(T) * .045, 0); }
    if (kind == 1) { size = px * s * 4.; c = vec4(ramp(T) * .2 / (1. + .5 * s), 0); }
    if (kind == 2) { size = max(px * 1.3 * s, 1.6); c = vec4(ramp(T + 300.) * (.35 + .65 * f) * s * s, 0); }
  }
  if (size == 0.) gl_Position = vec4(9, 9, 9, 1);
  gl_PointSize = min(size, 300.);
}`;
const FS = `#version 300 es
precision highp float; in vec4 c; uniform int pass; out vec4 o;
void main() { vec2 q = gl_PointCoord * 2. - 1.; float r = dot(q, q); if (r > 1.) discard; float w = (1. - r) * (1. - r); o = c * w; }`;
const QVS = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0, 1); }`;
const QFS = `#version 300 es
precision highp float; uniform sampler2D tex; uniform vec4 cam; uniform vec2 res; uniform float grid; uniform int fine; out vec4 o;
void main() {
  vec2 px = gl_FragCoord.xy - res * .5; px.x -= cam.w * res.x * .5; vec2 w = vec2(px.x, -px.y) / cam.z + cam.xy;
  vec2 g = abs(fract(w / grid + .5) - .5) * grid * cam.z; float l = 1. - smoothstep(.4, 1.2, min(g.x, g.y));
  vec3 bg = vec3(.032, .038, .055) + l * vec3(.022, .026, .036);
  vec3 sum = vec3(0);
  for (int j = 0; j < fine; j++) for (int i = 0; i < fine; i++) {
    vec4 f = texelFetch(tex, ivec2(gl_FragCoord.xy) * fine + ivec2(i, j), 0); float a = smoothstep(.42, .62, f.a);
    sum += mix(bg, min(f.rgb / max(f.a, 1e-3) * mix(.8, 1., smoothstep(.6, 1.1, f.a)), 1.), a);
  }
  o = vec4(sum / float(fine * fine), 1);
}`;
function program(vs, fs) {
  const p = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(p, o); }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) || 'shader error');
  return { p, u: n => gl.getUniformLocation(p, n) };
}
function initGL() {
  gl = view.getContext('webgl2', { antialias: false });
  if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) { gl = null; return notice('This browser does not support the graphics this page needs (WebGL2).'); }
  maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  prog.pts = program(VS, FS); prog.quad = program(QVS, QFS);
  gl.useProgram(prog.pts.p);
  gl.uniform3fv(prog.pts.u('pal'), new Float32Array(MATS.flatMap(m => m ? [1, 3, 5].map(k => parseInt(m.col.substr(k, 2), 16) / 255) : [0, 0, 0])));
  for (const q of ['pts', 'quad']) prog[q].loc = Object.fromEntries(['cam', 'res', 'h', 'pass', 'heat', 'grid', 'fine'].map(n => [n, prog[q].u(n)]));
  const points = buf => {
    const a = gl.createVertexArray(); gl.bindVertexArray(a); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 20, 16);
    return a;
  };
  vao = points(vbo = gl.createBuffer()); stillVao = points(stillVbo = gl.createBuffer());
  field = gl.createFramebuffer(); fieldTex = null;
  if (last) upload(last);
  uploadStill();
}
view.addEventListener('webglcontextlost', e => { e.preventDefault(); gl = null; });
view.addEventListener('webglcontextrestored', () => { initGL(); resize(); });

function upload(f) { count = f.count; if (gl) { gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(f.buf, 0, count * 5), gl.STREAM_DRAW); } }
// The part of a large target that is too far from the hit to simulate, drawn as fixed scenery.
function uploadStill() { if (gl && scene) { gl.bindBuffer(gl.ARRAY_BUFFER, stillVbo); gl.bufferData(gl.ARRAY_BUFFER, scene.still, gl.STATIC_DRAW); } }
function gridStep() { const t = 45 / cam.z, p = 10 ** Math.floor(Math.log10(t)); return +(p * [1, 2, 5, 10].find(k => k * p >= t)).toPrecision(3); }

// The stage is the part of the window the panel leaves free.
function stage() {
  const r = panel.getBoundingClientRect(), W = innerWidth, H = innerHeight;
  return r.width > W * .9 ? { x: 0, y: 0, w: W, h: r.top } : { x: 0, y: 0, w: panel.classList.contains('shut') && H <= 500 ? W : r.left, h: H };
}
const dpr = () => Math.min(devicePixelRatio || 1, coarse ? 1.75 : 2);
function draw() {
  if (!gl || !scene) return;
  const W = view.width, H = view.height, k = W / innerWidth, st = stage();
  const ox = (st.x + st.w / 2) / innerWidth * 2 - 1, cy = cam.y + (innerHeight / 2 - st.y - st.h / 2) / cam.z, c = [cam.x, cy, cam.z * k, ox];
  // When particles shrink to a few pixels, draw the solids larger and average down, which keeps thin walls and edges clean.
  const px = last.h * cam.z * k, fine = Math.min(px < 1.5 ? 3 : px < 4 ? 2 : 1, Math.floor(maxTex / Math.max(W, H)), Math.max(1, Math.floor(Math.sqrt((coarse ? 8e6 : 1.6e7) / (W * H))))), FW = W * fine, FH = H * fine;
  if (!fieldTex || fieldTex.W !== FW || fieldTex.H !== FH) {
    if (fieldTex) gl.deleteTexture(fieldTex);
    fieldTex = gl.createTexture(); fieldTex.W = FW; fieldTex.H = FH; gl.bindTexture(gl.TEXTURE_2D, fieldTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, FW, FH);
    gl.bindFramebuffer(gl.FRAMEBUFFER, field); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fieldTex, 0);
  }
  const points = (pass, fine = 1) => {
    const l = prog.pts.loc; gl.useProgram(prog.pts.p); gl.uniform4f(l.cam, c[0], c[1], c[2] * fine, c[3]); gl.uniform2f(l.res, W * fine, H * fine); gl.uniform1f(l.h, last.h); gl.uniform1i(l.pass, pass); gl.uniform1i(l.heat, heat);
    gl.drawArrays(gl.POINTS, 0, count);
  };
  gl.viewport(0, 0, FW, FH); gl.bindVertexArray(vao);
  gl.bindFramebuffer(gl.FRAMEBUFFER, field); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); points(0, fine);
  if (scene.still.length) { gl.uniform1f(prog.pts.loc.h, scene.stillH); gl.bindVertexArray(stillVao); gl.drawArrays(gl.POINTS, 0, scene.still.length / 5); gl.bindVertexArray(vao); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.disable(gl.BLEND);
  const l = prog.quad.loc; gl.useProgram(prog.quad.p); gl.uniform4fv(l.cam, c); gl.uniform2f(l.res, W, H); gl.uniform1f(l.grid, gridStep()); gl.uniform1i(l.fine, fine); gl.bindTexture(gl.TEXTURE_2D, fieldTex); gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); points(1);
  gl.blendFunc(gl.ONE, gl.ONE); points(2);
}

/* Placing the shell and target before firing */

const knob = $('knob');
let held = null; // the part being dragged, with the buffers and pose it started from
const canPlace = () => tab === 'range' && state === 'ready' && scene && last === scene;
const shellSize = () => { const d = shellNow(); return [d.w * d.cell / 2, d.h * d.cell / 2]; };
function partAt(px, py, slop) {
  if (!canPlace()) return null;
  const [x, y] = toWorld(px, py), [L, H] = shellSize(), s = slop / cam.z, a = $('rot').value * Math.PI / 180, dx = x - scene.pose.x, dy = y - scene.pose.y;
  if (Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) < L + s && Math.abs(dy * Math.cos(a) - dx * Math.sin(a)) < H + s) return 'shell';
  const b = new Float32Array(last.buf), hit = (f, i, r) => Math.abs(f[i] - x) < r && Math.abs(f[i + 1] - y) < r;
  for (let i = scene.shellN * 5; i < last.count * 5; i += 5) if (hit(b, i, Math.max(s * .5, last.h))) return 'target';
  for (let i = 0; i < scene.still.length; i += 5) if (hit(scene.still, i, Math.max(s * .5, scene.stillH))) return 'target';
  return null;
}
function grab(part, x, y) { held = { part, from: toWorld(x, y), base: new Float32Array(last.buf).slice(0, last.count * 5), still: scene.still.slice(), pose: { ...scene.pose }, rot: +$('rot').value }; }
function haul(x, y) {
  const { part, from, base, still, pose: p, rot } = held, w = toWorld(x, y), dx = w[0] - from[0], dy = w[1] - from[1], now = { ...p }, out = new Float32Array(last.buf), n = scene.shellN * 5;
  if (part === 'target') {
    now.tx += dx; now.ty += dy;
    for (let i = n; i < base.length; i += 5) { out[i] = base[i] + dx; out[i + 1] = base[i + 1] + dy; }
    for (let i = 0; i < still.length; i += 5) { scene.still[i] = still[i] + dx; scene.still[i + 1] = still[i + 1] + dy; }
    uploadStill();
  } else {
    if (part === 'shell') { now.x += dx; now.y += dy; }
    else { let d = Math.round(Math.atan2(w[1] - p.y, w[0] - p.x) * 180 / Math.PI + 90); if (d > 180) d -= 360; setPair('rot', d); }
    const a = ($('rot').value - rot) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    for (let i = 0; i < n; i += 5) { const u = base[i] - p.x, v = base[i + 1] - p.y; out[i] = now.x + u * c - v * s; out[i + 1] = now.y + u * s + v * c; }
  }
  scene.pose = now; upload(last); dirty = true;
}
function drop(keep) {
  if (!held) return;
  if (keep) pose = scene.pose; else setPair('rot', held.rot);
  held = null; rebuild(false);
}
function placeKnob() {
  knob.hidden = !canPlace();
  if (knob.hidden) return;
  const st = stage(), a = $('rot').value * Math.PI / 180, r = shellSize()[1] * cam.z + 34;
  const x = st.x + st.w / 2 + (scene.pose.x - cam.x) * cam.z + Math.sin(a) * r, y = st.y + st.h / 2 + (scene.pose.y - cam.y) * cam.z - Math.cos(a) * r;
  knob.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`; knob.style.visibility = x < st.w && y < st.h ? 'visible' : 'hidden';
}
knob.addEventListener('pointerdown', e => { if (!canPlace()) return; knob.setPointerCapture(e.pointerId); grab('turn', e.clientX, e.clientY); });
knob.addEventListener('pointermove', e => { if (held && held.part === 'turn') haul(e.clientX, e.clientY); });
knob.addEventListener('pointerup', () => drop(true)); knob.addEventListener('pointercancel', () => drop(false));
knob.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { setPair('rot', +$('rot').value + d); rebuild(false); } });
function fitTo(c, x0, y0, x1, y1) { const s = stage(); c.x = (x0 + x1) / 2; c.y = (y0 + y1) / 2; c.z = Math.max(.01, Math.min((s.w - 24) / (x1 - x0), (s.h - 24) / (y1 - y0))); dirty = true; }
let viewed = false; // the person panned or zoomed, so leave the view alone until they pick something new
const keepOrFit = () => viewed ? dirty = true : fitRange();
function fitRange() { viewed = false; if (scene) { const [a, b, c, d] = scene.box, m = .16 * (c - a); fitTo(cam, a - .03 * (c - a), b, c + m, d); showStatus(); } }

/* Builder */

let tab = 'range', ed = null, tool = 'brush', mat = MAT.steel_mild, mirror = true, undo = [], redo = [], line = null;
const img = document.createElement('canvas'), ictx = img.getContext('2d'), ectx = edit.getContext('2d');
const RGB = MATS.map(m => m ? [1, 3, 5].map(k => parseInt(m.col.substr(k, 2), 16)) : [0, 0, 0]);

function loadEditor(d, pad) {
  const p = pad ? Math.max(4, Math.round(Math.max(d.w, d.h) * .05)) : 0, w = d.w + 2 * p, h = d.h + 2 * p, data = new Uint8Array(w * h);
  for (let y = 0; y < d.h; y++) data.set(d.data.subarray(y * d.w, (y + 1) * d.w), (y + p) * w + p);
  ed = { w, h, cell: d.cell, data }; undo = []; redo = [];
  $('name').value = d.name; $('kind').value = d.kind; $('dspeed').value = d.speed;
  img.width = w; img.height = h; repaint(); fitTo(ecam, 0, 0, w, h); editButtons(); showStatus();
}
function repaint(x0 = 0, y0 = 0, x1 = ed.w, y1 = ed.h) {
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(ed.w, x1); y1 = Math.min(ed.h, y1);
  if (x1 <= x0 || y1 <= y0) return;
  const w = x1 - x0, im = ictx.createImageData(w, y1 - y0);
  for (let y = y0, k = 0; y < y1; y++) for (let x = x0; x < x1; x++, k += 4) { const m = ed.data[y * ed.w + x]; if (m) { im.data[k] = RGB[m][0]; im.data[k + 1] = RGB[m][1]; im.data[k + 2] = RGB[m][2]; im.data[k + 3] = 255; } }
  ictx.putImageData(im, x0, y0); dirty = true;
}
function drawEdit() {
  const k = edit.width / innerWidth, s = stage(), z = ecam.z, ox = s.x + s.w / 2 - ecam.x * z, oy = s.y + s.h / 2 - ecam.y * z;
  ectx.setTransform(k, 0, 0, k, 0, 0); ectx.fillStyle = '#0a0c11'; ectx.fillRect(0, 0, innerWidth, innerHeight);
  if (!ed) return;
  ectx.fillStyle = '#10131a'; ectx.fillRect(ox, oy, ed.w * z, ed.h * z);
  ectx.imageSmoothingEnabled = z < 1; ectx.drawImage(img, ox, oy, ed.w * z, ed.h * z);
  ectx.lineWidth = 1; ectx.strokeStyle = '#232936';
  if (z >= 7) {
    ectx.beginPath();
    for (let x = Math.max(0, Math.ceil(-ox / z)); x <= Math.min(ed.w, (innerWidth - ox) / z); x++) { ectx.moveTo(ox + x * z, oy); ectx.lineTo(ox + x * z, oy + ed.h * z); }
    for (let y = Math.max(0, Math.ceil(-oy / z)); y <= Math.min(ed.h, (innerHeight - oy) / z); y++) { ectx.moveTo(ox, oy + y * z); ectx.lineTo(ox + ed.w * z, oy + y * z); }
    ectx.stroke();
  }
  ectx.strokeStyle = '#4a5368'; ectx.strokeRect(ox, oy, ed.w * z, ed.h * z);
  if (mirror) { ectx.setLineDash([6, 6]); ectx.beginPath(); ectx.moveTo(ox, oy + ed.h * z / 2); ectx.lineTo(ox + ed.w * z, oy + ed.h * z / 2); ectx.stroke(); ectx.setLineDash([]); }
  if (line) {
    ectx.strokeStyle = MATS[mat].col; ectx.globalAlpha = .7; ectx.lineCap = 'round'; ectx.lineWidth = Math.max(1, $('size').value * z);
    for (const f of mirror ? [y => y, y => ed.h - y] : [y => y]) { ectx.beginPath(); ectx.moveTo(ox + line[0] * z, oy + f(line[1]) * z); ectx.lineTo(ox + line[2] * z, oy + f(line[3]) * z); ectx.stroke(); }
    ectx.globalAlpha = 1;
  }
}
// Paint every cell whose centre lies within the brush radius of the segment.
function stroke(xa, ya, xb, yb, m) {
  const r = $('size').value / 2, dx = xb - xa, dy = yb - ya, L = dx * dx + dy * dy;
  const x0 = Math.floor(Math.min(xa, xb) - r), x1 = Math.ceil(Math.max(xa, xb) + r), y0 = Math.floor(Math.min(ya, yb) - r), y1 = Math.ceil(Math.max(ya, yb) + r);
  for (let y = Math.max(0, y0); y < Math.min(ed.h, y1); y++) for (let x = Math.max(0, x0); x < Math.min(ed.w, x1); x++) {
    const px = x + .5 - xa, py = y + .5 - ya, t = L ? clamp((px * dx + py * dy) / L, 0, 1) : 0;
    if (Math.hypot(px - t * dx, py - t * dy) <= r || (r < 1 && x === Math.floor(xb) && y === Math.floor(yb))) { ed.data[y * ed.w + x] = m; if (mirror) ed.data[(ed.h - 1 - y) * ed.w + x] = m; }
  }
  repaint(x0, y0, x1, y1); if (mirror) repaint(x0, ed.h - y1, x1, ed.h - y0);
}
function flood(x, y) {
  if (x < 0 || y < 0 || x >= ed.w || y >= ed.h) return;
  const { w, data } = ed, was = data[y * w + x], stack = [y * w + x];
  if (was === mat) return;
  data[stack[0]] = mat;
  while (stack.length) {
    const i = stack.pop(), cx = i % w;
    for (const n of [cx ? i - 1 : -1, cx < w - 1 ? i + 1 : -1, i - w, i + w]) if (n >= 0 && n < data.length && data[n] === was) { data[n] = mat; stack.push(n); }
  }
}
function remember() { undo.push(ed.data.slice()); if (undo.length > 30) undo.shift(); redo = []; editButtons(); }
function travel(from, to) { if (!from.length) return; to.push(ed.data); ed.data = from.pop(); repaint(); editButtons(); }
function editButtons() {
  $('undo').disabled = !undo.length; $('redo').disabled = !redo.length; $('mirror').setAttribute('aria-pressed', mirror);
  for (const b of $('tools').children) b.setAttribute('aria-pressed', b.dataset.tool === tool);
  [...$('mats').children].forEach((b, i) => b.setAttribute('aria-pressed', i + 1 === mat));
  $('sizeOut').textContent = $('size').value; dirty = true;
}
function edited() {
  const d = crop({ kind: $('kind').value, name: $('name').value.trim() || 'My design', speed: clamp(+$('dspeed').value || 800, 1, 5000), cell: ed.cell, w: ed.w, h: ed.h, data: ed.data });
  if (!d) notice('Draw something first.');
  return d;
}
function setTab(t) {
  if (tab === t) return;
  tab = t; $('range').hidden = view.hidden = t !== 'range'; $('build').hidden = edit.hidden = t === 'range';
  $('tabRange').setAttribute('aria-selected', t === 'range'); $('tabBuild').setAttribute('aria-selected', t !== 'range');
  if (t === 'build') { if (state === 'running') { state = 'paused'; buttons(); } if (!ed) loadEditor(shellNow(), true); else fitTo(ecam, 0, 0, ed.w, ed.h); }
  dirty = true; showStatus();
}

/* Pointer input, shared by both canvases */

const ptrs = new Map();
let act = null, pinch = null;
const camNow = () => tab === 'range' ? cam : ecam;
const toWorld = (x, y) => { const s = stage(), c = camNow(); return [c.x + (x - s.x - s.w / 2) / c.z, c.y + (y - s.y - s.h / 2) / c.z]; };
function zoomAt(x, y, k) { if (tab === 'range') viewed = true; const c = camNow(), a = toWorld(x, y); c.z = clamp(c.z * k, tab === 'range' ? .5 : .05, tab === 'range' ? 2e5 : 80); const b = toWorld(x, y); c.x += a[0] - b[0]; c.y += a[1] - b[1]; dirty = true; showStatus(); }
function cancelStroke() { if (act === 'move') drop(false); if (act === 'paint') { ed.data = undo.pop(); repaint(); editButtons(); } line = null; act = null; }
for (const cv of [view, edit]) {
  cv.addEventListener('pointerdown', e => {
    cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptrs.size > 1) { cancelStroke(); act = 'pinch'; pinch = null; return; }
    const part = tab === 'range' && e.button === 0 && partAt(e.clientX, e.clientY, e.pointerType === 'mouse' ? 6 : 22);
    if (part) { act = 'move'; grab(part, e.clientX, e.clientY); return; }
    if (tab === 'range' || tool === 'pan' || e.button > 0) { act = 'pan'; return; }
    const [x, y] = toWorld(e.clientX, e.clientY);
    if (tool === 'line') { act = 'line'; line = [x, y, x, y]; dirty = true; return; }
    remember();
    if (tool === 'fill') { flood(Math.floor(x), Math.floor(y)); if (mirror) flood(Math.floor(x), ed.h - 1 - Math.floor(y)); repaint(); act = 'paint'; return; }
    act = 'paint'; stroke(x, y, x, y, tool === 'erase' ? 0 : mat);
  });
  cv.addEventListener('pointermove', e => {
    const p = ptrs.get(e.pointerId);
    if (!p) { if (cv === view && e.pointerType === 'mouse') cv.style.cursor = partAt(e.clientX, e.clientY, 6) ? 'move' : 'default'; return; }
    const [x0, y0] = p, x = e.clientX, y = e.clientY, c = camNow();
    p[0] = x; p[1] = y;
    if (act === 'pinch' && ptrs.size === 2) {
      const [a, b] = [...ptrs.values()], n = { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 };
      if (pinch) { c.x -= (n.x - pinch.x) / c.z; c.y -= (n.y - pinch.y) / c.z; zoomAt(n.x, n.y, n.d / pinch.d); }
      pinch = n;
    } else if (act === 'move') haul(x, y);
    else if (act === 'pan') { if (tab === 'range') viewed = true; c.x -= (x - x0) / c.z; c.y -= (y - y0) / c.z; dirty = true; }
    else if (act === 'line') { [line[2], line[3]] = toWorld(x, y); dirty = true; }
    else if (act === 'paint' && tool !== 'fill') stroke(...toWorld(x0, y0), ...toWorld(x, y), tool === 'erase' ? 0 : mat);
  });
  const up = e => {
    if (!ptrs.delete(e.pointerId)) return;
    if (e.type === 'pointercancel') cancelStroke();
    if (act === 'line') { remember(); stroke(...line, mat); line = null; }
    if (act === 'move') drop(true);
    pinch = null;
    if (!ptrs.size) act = null; else if (act !== 'pinch') act = null;
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.deltaMode ? .05 : .0015))); }, { passive: false });
  cv.addEventListener('contextmenu', e => e.preventDefault());
}

/* Controls */

function shut(v) { panel.classList.toggle('shut', v); $('toggle').textContent = v ? 'Show' : 'Hide'; $('toggle').setAttribute('aria-expanded', !v); dirty = true; if (tab === 'range') keepOrFit(); else fitTo(ecam, 0, 0, ed.w, ed.h); }
function setPair(id, v) { $(id).value = v; $(id + 'N').value = $(id).value; }
for (const id of ['speed', 'rot', 'angle', 'aim', 'thickness']) {
  const r = $(id), n = $(id + 'N'); n.min = r.min; n.max = r.max; n.step = r.step; n.value = r.value;
  r.addEventListener('input', () => { n.value = r.value; rebuild(false); });
  n.addEventListener('change', () => { setPair(id, n.value); rebuild(false); });
}
function useShell() {
  const d = shellNow(); pose = null; setPair('rot', 0); setPair('speed', d.speed);
  setPair('thickness', d.thickness || d.h * d.cell * 300); rebuild();
}
$('shell').onchange = () => { $('pick').value = $('shell').value; useShell(); };
$('target').onchange = () => { pose = null; if ($('target').value === 'slope') setPair('angle', 50); if ($('target').value === 'plate') setPair('angle', 0); useTarget(); rebuild(); };
function useTarget() { const d = library[$('target').value]; if (d) { setPair('angle', 0); setPair('aim', Math.round((d.aim || 0) * 100)); } }
$('rate').oninput = () => { speedSet = true; real = 0; showRate(); };
$('rate').onchange = () => { if (state === 'ready') rebuild(false); };
$('fire').onclick = fire; $('reset').onclick = reset;
const oneStep = () => { setTab('range'); if (state === 'building') return; state = 'paused'; stepOnce = true; buttons(); };
$('step').onclick = oneStep; $('toggle').onclick = () => shut(!panel.classList.contains('shut'));
const toggleHeat = () => { heat = !heat; $('heat').setAttribute('aria-pressed', heat); dirty = true; };
$('heat').onclick = toggleHeat; $('fit').onclick = fitRange; $('home').onclick = () => { pose = null; setPair('rot', 0); rebuild(); }; $('fitEdit').onclick = () => fitTo(ecam, 0, 0, ed.w, ed.h);
$('tabRange').onclick = () => setTab('range'); $('tabBuild').onclick = () => setTab('build');
$('import').onclick = () => $('file').click();
$('file').onchange = () => { importFile($('file').files[0]); $('file').value = ''; };
const picked = () => library[$('pick').value];
$('pick').onchange = buttons;
$('export').onclick = () => download(picked());
$('open').onclick = () => { loadEditor(picked(), true); setTab('build'); };
$('remove').onclick = () => {
  const d = picked(), sh = shellNow(), tg = library[$('target').value];
  if (d.builtin || !confirm(`Remove "${d.name}" from this browser?`)) return;
  library.splice(library.indexOf(d), 1); persist();
  $('shell').value = $('target').value = ''; fillLists();
  if (sh !== d) $('shell').value = library.indexOf(sh);
  if (tg && tg !== d) $('target').value = library.indexOf(tg);
  $('pick').value = $('shell').value;
  if (sh === d) useShell(); else rebuild();
};
for (const b of $('tools').children) b.onclick = () => { tool = b.dataset.tool; editButtons(); };
MATS.forEach((m, i) => {
  if (!m) return;
  const b = document.createElement('button'), s = document.createElement('i'); s.style.background = m.col; b.append(s, m.name);
  b.onclick = () => { mat = i; if (tool === 'erase' || tool === 'pan') tool = 'brush'; editButtons(); };
  $('mats').append(b); $('from').add(new Option(m.name, i));
});
$('size').oninput = editButtons;
const toggleMirror = () => { mirror = !mirror; editButtons(); };
$('mirror').onclick = toggleMirror; $('undo').onclick = () => travel(undo, redo); $('redo').onclick = () => travel(redo, undo);
$('replace').onclick = () => { const f = +$('from').value; if (!ed.data.includes(f)) return notice(`No ${MATS[f].name} in this design.`); remember(); ed.data = ed.data.map(m => m === f ? mat : m); repaint(); };
$('blank').onclick = () => {
  const w = Math.round(clamp(+$('nw').value || 240, 8, 2048)), h = Math.round(clamp(+$('nh').value || 80, 8, 2048)), cell = clamp(+$('nc').value || 1, .1, 50) / 1000;
  loadEditor({ kind: $('kind').value, name: 'My design', speed: 800, w, h, cell, data: new Uint8Array(w * h) });
};
$('save').onclick = () => {
  const d = edited(); if (!d) return;
  const i = library.findIndex(q => !q.builtin && q.name === d.name && q.kind === d.kind);
  if (i < 0) library.push(d); else library[i] = d;
  fillLists(d); setTab('range'); if (d.kind === 'projectile') useShell(); else { pose = null; useTarget(); rebuild(); }
  if (persist()) notice(`Saved ${d.name}.`);
};
$('exportEdit').onclick = () => { const d = edited(); if (d) download(d); };

addEventListener('keydown', e => {
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range') return;
  const k = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) { if (tab === 'build' && (k === 'z' || k === 'y')) { e.preventDefault(); k === 'y' || e.shiftKey ? travel(redo, undo) : travel(undo, redo); } return; }
  if (e.altKey) return;
  if (k === ' ') { if (e.target.tagName === 'BUTTON') return; e.preventDefault(); if (!e.repeat) fire(); }
  else if (tab === 'range') ({ s: oneStep, r: reset, h: toggleHeat })[k]?.();
  else { const t = { b: 'brush', e: 'erase', f: 'fill', l: 'line', p: 'pan' }[k]; if (t) { tool = t; editButtons(); } else if (k === 'm') toggleMirror(); }
});
addEventListener('dragover', e => { e.preventDefault(); app.classList.add('drop'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) app.classList.remove('drop'); });
addEventListener('drop', e => { e.preventDefault(); app.classList.remove('drop'); importFile(e.dataTransfer.files[0]); });

function resize() {
  for (const c of [view, edit]) { c.width = Math.round(innerWidth * dpr()); c.height = Math.round(innerHeight * dpr()); }
  if (tab === 'range') keepOrFit(); else fitTo(ecam, 0, 0, ed.w, ed.h);
  dirty = true;
}
addEventListener('resize', resize);

let prev = 0;
function loop(t) {
  const dt = Math.min(.05, (t - prev) / 1000 || 0); prev = t;
  tick(dt);
  if (dirty) { dirty = false; tab === 'range' ? draw() : drawEdit(); placeKnob(); }
  requestAnimationFrame(loop);
}
if ($('notice').className) notice('');
fillLists(); editButtons(); initGL(); resize(); useShell(); requestAnimationFrame(loop);
