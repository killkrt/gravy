// node test/physics.test.mjs [caso]
// Senza argomenti lancia ogni caso in un processo separato, poi misura i tempi da soli (così non si disturbano).
import { spawn as proc } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { Sim } from '../src/physics.js';
import { spawn, loadScene, SCENES } from '../src/scenes.js';
import { rng } from '../src/physics.js';
let fail = 0;
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fail++; };
const mk = () => { const s = new Sim(); s.random = rng(42); return s; };
const L = s => { let l = 0; for (let i = 0; i < s.n; i++) l += s.m[i] * (s.x[i] * s.vy[i] - s.y[i] * s.vx[i]) + 0.5 * s.m[i] * s.r[i] ** 2 * s.w[i]; return l; };


const CASES = {};
for (const type of ['roccioso', 'gigante', 'stella']) CASES['riposo:' + type] = () => {
  const s = mk(), b = spawn(s, type, { x: 0, y: 0 }), R0 = b.R;
  for (let i = 0; i < 1200; i++) s.step();
  let rms = 0; for (let i = 0; i < s.n; i++) rms += (s.vx[i] - b.vx) ** 2 + (s.vy[i] - b.vy) ** 2; rms = Math.sqrt(rms / s.n);
  ok(b.alive && b.count > 0.98 * s.n && Math.abs(b.R / R0 - 1) < 0.12, `${type}: integro a riposo (R ${R0.toFixed(1)} -> ${b.R.toFixed(1)}, ${b.count}/${s.n})`);
  ok(rms < 9, `${type}: agitazione ${rms.toFixed(2)} u/s; deriva ${Math.hypot(b.vx, b.vy).toFixed(3)}; spin ${b.spin.toFixed(4)}`);
};
CASES.albero = () => {
  const s = mk(); loadScene(s, 'sistema'); s.gravity();
  let e = 0, c = 0;
  for (let i = 0; i < s.n; i += 37) {
    let gx = 0, gy = 0;
    for (let j = 0; j < s.n; j++) { const dx = s.x[j] - s.x[i], dy = s.y[j] - s.y[i], k = s.m[j] / (dx * dx + dy * dy + 6) ** 1.5; gx += dx * k; gy += dy * k; }
    e += Math.hypot(gx - s.ax[i], gy - s.ay[i]); c += Math.hypot(gx, gy);
  }
  ok(e / c < 0.01, `errore Barnes-Hut contro somma diretta ${(100 * e / c).toFixed(3)}%`);
};
CASES.campo = () => {
  const s = mk(); loadScene(s, 'orizzonte'); for (let i = 0; i < 30; i++) s.step();
  const N = 400, pts = new Float64Array(N * 2), g = new Float64Array(N * 2);
  for (let i = 0; i < N * 2; i++) pts[i] = (s.random() - .5) * 2600;
  s.field(pts, g, N);
  let e = 0, c = 0;
  for (let p = 0; p < N; p++) {
    let gx = 0, gy = 0;
    const add = (x, y, m, s2) => { const dx = x - pts[p * 2], dy = y - pts[p * 2 + 1], k = m / (dx * dx + dy * dy + s2) ** 1.5; gx += dx * k; gy += dy * k; };
    for (let j = 0; j < s.n; j++) add(s.x[j], s.y[j], s.m[j], 6);
    for (const h of s.holes) add(h.x, h.y, h.m, h.R * h.R * .3);
    e += Math.hypot(gx - g[p * 2], gy - g[p * 2 + 1]); c += Math.hypot(gx, gy);
  }
  ok(e / c < 0.01, `campo: errore contro somma diretta ${(100 * e / c).toFixed(3)}%`);
  // guardare il campo non deve cambiare la simulazione
  const run = look => { const q = mk(); loadScene(q, 'orizzonte'); for (let i = 0; i < 60; i++) { if (look) q.field(pts, g, N, -.01); q.step(); } return q; };
  const A = run(false), B = run(true);
  let same = A.n === B.n; for (let i = 0; i < A.n; i++) if (A.x[i] !== B.x[i] || A.y[i] !== B.y[i]) same = false;
  ok(same, 'campo: la lettura non altera la simulazione');
};
CASES.rotazione = () => {
  const s = mk(), b = spawn(s, 'roccioso', { x: 0, y: 0, spin: 0.5 }), l0 = L(s);
  for (let i = 0; i < 900; i++) s.step();
  ok(Math.abs(L(s) / l0 - 1) < 0.05, `momento angolare ${(L(s) / l0).toFixed(3)}; spin ${b.spin.toFixed(3)}`);
};
CASES.esplosione = () => {
  const s = mk(), b = spawn(s, 'roccioso', { x: 0, y: 0 });
  s.explode(b, 0, 0, 1.2); for (let i = 0; i < 240; i++) s.step();
  const big = Math.max(0, ...s.bodies.map(q => q.count));
  ok(big < 310, `esplosione: frammento maggiore ${big}/620, ${s.bodies.length} corpi`);
};
CASES.taglio = () => {
  const s = mk(); spawn(s, 'roccioso', { x: 0, y: 0 });
  s.slice(-200, 3, 200, 3, 1); for (let i = 0; i < 90; i++) s.step();
  const c = s.bodies.map(q => q.count).sort((a, b) => b - a);
  ok(c.length >= 2 && c[1] > 200, `taglio: metà ${c.slice(0, 3)}`);
};
for (const key of Object.keys(SCENES)) CASES['scena:' + key] = () => {
  const s = mk(); loadScene(s, key); const n0 = s.n;
  for (let i = 0; i < 900; i++) s.step();
  let nan = 0; for (let i = 0; i < s.n; i++) if (!Number.isFinite(s.x[i] + s.vx[i] + s.heat[i])) nan++;
  ok(nan === 0, `${key}: ${n0}->${s.n} granelli | ${s.bodies.filter(b => b.count > 40).map(b => `${b.name}:${b.count}`).join(' ')} | persi ${s.lost}`);
};
const TIMING = () => {
  for (const key of ['sistema', 'orizzonte']) {
    const s = mk(); loadScene(s, key); for (let i = 0; i < 60; i++) s.step();
    const t0 = performance.now(); for (let i = 0; i < 200; i++) s.step();
    const ms = (performance.now() - t0) / 200;
    ok(ms < 12, `tempi ${key}: ${ms.toFixed(2)} ms/passo con ${s.n} granelli`);
  }
};
const arg = process.argv[2];
if (arg) { (arg === 'tempi' ? TIMING : CASES[arg])(); process.exit(fail ? 1 : 0); }
const queue = Object.keys(CASES);
const run = name => new Promise(res => proc(process.execPath, [process.argv[1], name], { stdio: 'inherit' }).on('exit', c => { if (c) fail++; res(); }));
await Promise.all(Array.from({ length: Math.max(1, Math.min(6, availableParallelism() - 2)) }, async () => { while (queue.length) await run(queue.shift()); }));
await run('tempi');
console.log(fail ? `${fail} casi falliti` : 'tutto ok');
process.exit(fail ? 1 : 0);
