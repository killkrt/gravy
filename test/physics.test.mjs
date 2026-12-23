// node test/physics.test.mjs [caso]
// Senza argomenti lancia ogni caso in un processo separato, poi misura i tempi da soli (così non si disturbano).
import { spawn as proc } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { Sim, GAS } from '../src/physics.js';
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
CASES.forze = () => {
  for (const key of ['sistema', 'roche', 'orizzonte']) {
    const s = mk(); loadScene(s, key);
    let worst = 0, anti = 0, sum = 0;
    const big = [...s.all()].filter(b => b.hole || b.count > 40), G = b => b.hole ? [[b.x, b.y, b.m, b.R * b.R * .3]] : Array.from({ length: s.n }, (_, i) => i).filter(i => s.bodies[s.body[i]] === b).map(i => [s.x[i], s.y[i], s.m[i], 6]);
    for (const b of big) {
      const F = s.forces(b), mine = G(b);
      sum = Math.max(sum, Math.hypot(F.parts.reduce((a, p) => a + p.fx, 0) - F.fx, F.parts.reduce((a, p) => a + p.fy, 0) - F.fy) / Math.hypot(F.fx, F.fy));
      for (const p of F.parts) {
        if (!p.body) continue;
        let fx = 0, fy = 0;
        for (const [X, Y, M, a] of G(p.body)) for (const [x, y, m, c] of mine) { const dx = X - x, dy = Y - y, k = M * m / (dx * dx + dy * dy + Math.max(a, c)) ** 1.5; fx += dx * k; fy += dy * k; }
        worst = Math.max(worst, Math.hypot(fx - p.fx, fy - p.fy) / Math.hypot(fx, fy));
        const back = s.forces(p.body).parts.find(q => q.body === b);
        anti = Math.max(anti, Math.hypot(back.fx + p.fx, back.fy + p.fy) / Math.hypot(p.fx, p.fy));
      }
    }
    ok(worst < .02 && anti < 1e-9 && sum < 1e-9, `forze ${key}: errore massimo contro somma diretta ${(100 * worst).toFixed(2)}%, azione = reazione, risultante = somma`);
  }
};
CASES.scontro = () => {
  const watch = (key, n, seed = 42) => { const s = mk(), out = []; s.random = rng(seed); loadScene(s, key); s.events.length = 0; for (let i = 0; i < n; i++) { s.step(); out.push(...s.events.filter(e => e.type === 'impact' && e.v > 12)); s.events.length = 0; } return out; };
  const a = watch('impatto', 420), b = watch('sistema', 600);
  ok(a.length && Math.max(...a.map(e => e.v)) > 80 && Math.max(...a.map(e => e.R)) > 60, `scontro: segnalato fra i due mondi (${a.map(e => `R ${e.R.toFixed(0)} a ${e.v.toFixed(0)} u/s`).slice(0, 3)})`);
  for (const seed of [1, 2, 3]) { const big = watch('impatto', 420, seed).filter(e => e.R > 24).length; ok(big >= 1 && big <= 3, `scontro: un urto non si ripete (seme ${seed}: ${big})`); }
  ok(b.length < 3, `scontro: nessun falso allarme nel Sistema a riposo (${b.length})`);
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
// gli scenari mantengono ciò che promettono
const run_ = (s, secs, stop) => { for (let i = 0; i < secs * 60 && !stop?.(); i++) s.step(); return s; };
CASES.supernova = () => {
  const s = mk(); loadScene(s, 'supernova'); run_(s, 5.5); const shot = s.save();
  ok(s.bodies.some(b => b.name === 'Vega') && !s.holes.length, 'supernova: la stella è intatta prima dello scoppio');
  run_(s, 1); ok(s.holes.length === 1 && s.events.filter(e => e.type === 'explosion').length === 1, 'supernova: esplode e lascia un buco nero');
  s.restore(shot); ok(!s.holes.length, 'supernova: annullando torna la stella'); run_(s, 1); ok(s.holes.length === 1, 'supernova: dopo averla annullata scoppia di nuovo');
};
CASES.abbraccio = () => {
  const s = mk(); loadScene(s, 'abbraccio'); run_(s, 45, () => s.holes.length < 2);
  ok(s.holes.length === 1 && s.time > 10, `abbraccio: i buchi neri si fondono dopo ${s.time.toFixed(1)} s`);
  const w = mk(), v = Math.sqrt(4e7 / 900); w.addHole({ x: -450, y: 0, vy: -v / 2, m: 2e7 }); w.addHole({ x: 450, y: 0, vy: v / 2, m: 2e7 }); run_(w, 120);
  const [a, b] = w.holes; ok(b && Math.abs(Math.hypot(a.x - b.x, a.y - b.y) / 900 - 1) < .1 && Math.hypot(a.vx + b.vx, a.vy + b.vy) < 1e-6, 'abbraccio: da lontano due buchi neri restano in orbita, quantità di moto conservata');
};
for (const [key, secs, want] of [['otto', 90, 3], ['carillon', 75, 6]]) CASES['ordine:' + key] = () => {
  const s = mk(); loadScene(s, key); run_(s, secs); const n = s.bodies.filter(b => b.count > 40).length;
  ok(n === want, `${key}: ancora ${n} corpi su ${want} dopo ${secs} s`);
};
// luce delle stelle
const grains = (s, b) => Array.from({ length: s.n }, (_, i) => i).filter(i => s.bodies[s.body[i]] === b);
CASES.luce = () => {
  const s = mk(); spawn(s, 'stella', { x: 0, y: 0, size: 1500 }); const p = spawn(s, 'asteroide', { x: 420, y: 0, vy: 170, size: 220 }); run_(s, 4);
  const a = Math.atan2(p.y, p.x), side = k => { const g = grains(s, p).filter(i => k * ((s.x[i] - p.x) * Math.cos(a) + (s.y[i] - p.y) * Math.sin(a)) > p.R * .6); return [g.reduce((q, i) => q + s.heat[i], 0) / g.length, g.reduce((q, i) => q + s.lit[i], 0) / g.length]; };
  const [day, sun] = side(-1), [night, dark] = side(1);
  ok(sun > 20 && dark < sun * .02, `luce: illumina solo la faccia esposta (flusso ${sun.toFixed(1)} contro ${dark.toFixed(2)})`);
  ok(day > .06 && day > night * 4, `luce: scalda il giorno, non la notte (calore ${day.toFixed(3)} contro ${night.toFixed(3)})`);
};
CASES.chioma = () => {
  const s = mk(), c0 = 220; spawn(s, 'stella', { x: 0, y: 0, size: 1500 }); const c = spawn(s, 'ghiaccio', { x: 700, y: 0, vy: 135, size: c0 }), m0 = c.m;
  let M0 = 0; for (let i = 0; i < s.n; i++) M0 += s.m[i];
  run_(s, 3.5); let M = 0, out = 0, k = 0, dot = 0;
  for (let i = 0; i < s.n; i++) { M += s.m[i]; if (s.mat[i] !== GAS || s.base[i] > .6) continue; const d = Math.hypot(c.x, c.y); dot += ((s.x[i] - c.x) * c.x + (s.y[i] - c.y) * c.y) / d; if (Math.hypot(s.x[i], s.y[i]) > d) out++; k++; }
  ok(k > 60 && out > k * .9 && dot / k > 40, `chioma: ${k} granelli di vapore maturo, ${(100 * out / k).toFixed(0)}% dal lato opposto alla stella, coda media ${(dot / k).toFixed(0)}`);
  ok(M <= M0 * (1 + 1e-9) && M > M0 * .9999 && c.m < m0, `chioma: la cometa si consuma (${(100 * c.m / m0).toFixed(1)}% della massa) e nulla si crea`);
  const shot = s.save(); let g0 = s.gas; run_(s, 1); s.restore(shot); let g = 0; for (let i = 0; i < s.n; i++) if (s.mat[i] === GAS) g++; ok(g === g0 && s.gas === g0 && g > k, 'chioma: annullando il vapore torna com’era');
  const far = mk(); spawn(far, 'stella', { x: 0, y: 0, size: 1500 }); spawn(far, 'ghiaccio', { x: 2600, y: 0, vy: 60 }); run_(far, 5); ok(!far.gas, 'chioma: lontano dalla stella il ghiaccio resta intatto');
  const none = mk(); spawn(none, 'ghiaccio', { x: 0, y: 0 }); run_(none, 5); ok(!none.gas, 'chioma: senza stelle non succede nulla');
};
CASES.eclissi = () => {
  const s = mk(); spawn(s, 'stella', { x: 0, y: 0, size: 1500 }); spawn(s, 'roccioso', { x: 450, y: 0, size: 1000 }); const c = spawn(s, 'ghiaccio', { x: 640, y: 0, size: 60 });
  s._light(); const dark = grains(s, c).reduce((q, i) => q + s.lit[i], 0); s.translate(c, 0, 300); s._light(); const day = grains(s, c).reduce((q, i) => q + s.lit[i], 0);
  ok(dark === 0 && day > 50, `eclissi: all’ombra di un pianeta la cometa non riceve luce (${dark.toFixed(1)} contro ${day.toFixed(0)})`);
};
CASES.sciame = () => {
  const s = mk(); spawn(s, 'azzurra', { x: 0, y: 0, size: 2400 });
  for (let k = 0; k < 20; k++) { const a = k * .314; spawn(s, 'ghiaccio', { x: 520 * Math.cos(a), y: 520 * Math.sin(a), vx: -245 * Math.sin(a), vy: 245 * Math.cos(a), size: 80 }); }
  let top = 0; for (let i = 0; i < 900; i++) { s.step(); top = Math.max(top, s.gas); }
  ok(top > 800 && top <= 1501, `sciame: il vapore resta entro il limite (massimo ${top})`);
};
CASES['ordine:chiome'] = () => { const s = mk(); loadScene(s, 'chiome'); run_(s, 40); const n = s.bodies.filter(b => b.ice > 60).length; ok(n === 3, `chiome: dopo 40 s ci sono ancora ${n} comete su 3`); };
CASES.genesi = () => { const s = mk(); loadScene(s, 'genesi'); run_(s, 25); const n = s.bodies.filter(b => b.count > 100 && !b.star).length; ok(n >= 4, `genesi: ${n} pianeti nati in 25 s`); };
for (const key of Object.keys(SCENES)) CASES['scena:' + key] = () => {
  const s = mk(); loadScene(s, key); const n0 = s.n;
  for (let i = 0; i < 900; i++) s.step();
  let nan = 0; for (let i = 0; i < s.n; i++) if (!Number.isFinite(s.x[i] + s.vx[i] + s.heat[i])) nan++;
  ok(nan === 0, `${key}: ${n0}->${s.n} granelli | ${s.bodies.filter(b => b.count > 40).map(b => `${b.name}:${b.count}`).join(' ')} | persi ${s.lost}`);
};
const TIMING = () => {
  for (const key of ['sistema', 'orizzonte', 'anelli', 'galassie', 'chiome']) {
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
