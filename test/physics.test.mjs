// node test/physics.test.mjs [caso]
// Senza argomenti lancia ogni caso in un processo separato, poi misura i tempi da soli (così non si disturbano).
import { spawn as proc } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { Sim, GAS, DUST, WORLD, jetLength } from '../src/physics.js';
import { spawn, loadScene, SCENES } from '../src/scenes.js';
import { Stroke, rings } from '../src/spray.js';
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
// polvere e granelli messi a mano
const overlaps = (s, from = 0) => { let k = 0; for (let i = from; i < s.n; i++) for (let j = 0; j < i; j++) if (!(s.mat[i] === DUST && s.mat[j] === DUST) && Math.hypot(s.x[i] - s.x[j], s.y[i] - s.y[j]) < s.r[i] + s.r[j]) k++; return k; };
CASES['anelli:pianeta'] = () => {
  const s = mk(), b = spawn(s, 'gigante', { x: -900, y: 200, vx: 70, vy: -20 }), n0 = s.n, bands = [], x0 = b.x;
  for (let k = 0; k < 3; k++) { const from = s.n; bands.push([from, rings(s, b).n, b.R * [1.4, 1.87, 2.6][k], b.R * [1.8, 2.5, 3.05][k]]); }
  let vx = 0; for (let i = n0; i < s.n; i++) vx += s.vx[i] / (s.n - n0); const n1 = s.n;
  ok(bands.every(q => q[1] > 190) && Math.abs(vx - 70) < 8, `anelli: tre fasce, una per volta (${bands.map(q => q[1])}), con la velocità del pianeta (${vx.toFixed(0)} u/s)`);
  ok(rings(s, b).no === 'full' && s.n === n1, 'anelli: alla quarta richiesta non aggiunge nulla');
  run_(s, 20); let bound = 0; for (let i = n0; i < s.n; i++) { const d = Math.hypot(s.x[i] - b.x, s.y[i] - b.y) / b.R; if (d > 1.25 && d < 3.4) bound++; }
  ok(bound > .95 * (n1 - n0) && b.x - x0 > 1200, `anelli: dopo 20 s ${(100 * bound / (n1 - n0)).toFixed(0)}% dei granelli è ancora attorno al pianeta, che si è spostato di ${(b.x - x0).toFixed(0)}`);
};
CASES['anelli:buco'] = () => {
  const s = mk(), h = spawn(s, 'buco', { x: 0, y: 0, vx: 40 }), { n } = rings(s, h); run_(s, 20); let k = 0; for (let i = 0; i < s.n; i++) if (Math.hypot(s.x[i] - h.x, s.y[i] - h.y) < 7.5 * h.R) k++;
  ok(n > 190 && k > .95 * n, `anelli: attorno a un buco nero, dopo 20 s ne restano ${k} su ${n}`);
  const a = spawn(s, 'asteroide', { x: 900, y: 0 }), n0 = s.n; ok(rings(s, a).no === 'small' && s.n === n0, 'anelli: nessuno attorno a un asteroide');
};
CASES.spruzzo = () => {
  for (const key of ['roccia', 'ghiaccio']) {
    const s = mk(), S = new Stroke(s, { key, R: 40, cover: .4, orbit: false }); S.dab(0, 0); S.line(0, 0, 200, 0); S.line(200, 0, 60, 30);
    const n = s.n, bad = overlaps(s); let M = 0, v = 0; for (let i = 0; i < n; i++) M += s.m[i];
    run_(s, .5); for (let i = 0; i < s.n; i++) v = Math.max(v, Math.hypot(s.vx[i], s.vy[i])); run_(s, 3.5);
    let far = 0; for (let i = 0; i < s.n; i++) if (s.x[i] < -50 || s.x[i] > 250 || Math.abs(s.y[i]) > 90) far++;
    ok(n > 300 && !bad && v < Math.sqrt(2 * M / 40) && !far, `spruzzo: ${n} granelli di ${key} senza sovrapposizioni, dopo 4 s ${far} schizzati via (massimo ${v.toFixed(0)} u/s, contro ${Math.sqrt(2 * M / 40).toFixed(0)} di fuga)`);
  }
  const s = mk(), b = spawn(s, 'oceanico', { x: 0, y: 0 }), n0 = s.n, S = new Stroke(s, { key: 'polvere', R: 60, cover: .3 }); S.dab(b.R, 0); S.line(b.R, 0, -b.R, 0);
  ok(s.n > n0 + 100 && !overlaps(s, n0), `spruzzo: nessuno dei ${s.n - n0} granelli di polvere nasce dentro il pianeta`);
  const ring = mk(), p = spawn(ring, 'oceanico', { x: 0, y: 0, vx: 50 }), m0 = ring.n, O = new Stroke(ring, { key: 'polvere', R: 15 }); O.dab(170, 0);
  for (let k = 0; k < 60; k++) { const q = a => [170 * Math.cos(a * Math.PI / 30), 170 * Math.sin(a * Math.PI / 30)]; O.line(...q(k), ...q(k + 1)); }
  const m1 = ring.n; run_(ring, 20); let k = 0; for (let i = m0; i < m1; i++) { const d = Math.hypot(ring.x[i] - p.x, ring.y[i] - p.y); if (d > 130 && d < 210) k++; }
  ok(m1 - m0 > 200 && k > .95 * (m1 - m0), `spruzzo: con Orbita, dopo 20 s ${k} granelli su ${m1 - m0} girano ancora attorno al pianeta`);
};
CASES['spruzzo:tratto'] = () => {
  // lo stesso percorso in un colpo solo o in tanti pezzetti: stessa quantità, nessun buco
  const draw = cuts => { const s = mk(), S = new Stroke(s, { key: 'polvere', R: 30 }); S.dab(-1000, 0); for (let k = 0; k < cuts; k++) S.line(-1000 + 2000 * k / cuts, 0, -1000 + 2000 * (k + 1) / cuts, 0); return s; };
  const a = draw(1), b = draw(700), least = s => { const q = new Array(33).fill(0); for (let i = 0; i < s.n; i++) q[Math.floor((s.x[i] + 1030) / 62.5)]++; return Math.min(...q.slice(0, 32)) / (s.n / 33); };
  ok(Math.abs(a.n - b.n) < 3 && least(a) > .55 && least(b) > .55, `spruzzo: ${a.n} granelli con un segmento, ${b.n} con 700; tratto continuo (minimo ${least(a).toFixed(2)} e ${least(b).toFixed(2)} della media)`);
  const s = mk(), S = new Stroke(s, { key: 'roccia', R: 40 }); S.dab(WORLD - 140, 0); let far = 0; for (let i = 0; i < s.n; i++) if (s.x[i] > WORLD - 150) far++; ok(S.edge && s.n && !far, 'spruzzo: nessun granello oltre il margine dal bordo');
};
CASES['spruzzo:limite'] = () => {
  const s = mk(); let told = 0; const S = new Stroke(s, { key: 'polvere', R: 200, cover: .4, orbit: false, before: () => told++ }); S.dab(-3000, 0); for (let k = 0; k < 8; k++) S.line(-3000 + 700 * k, 0, -2300 + 700 * k, 0);
  ok(s.n === s.max && S.full && told === 1, `spruzzo: si ferma al limite (${s.n} granelli) e il tratto si salva una volta sola`);
  const b = spawn(s, 'buco', { x: 0, y: 3000 }); ok(rings(s, b).no === 'limit' && s.n === s.max, 'anelli: rifiutati al limite di granelli');
};
CASES['spruzzo:annulla'] = () => {
  const s = mk(); loadScene(s, 'sistema'); run_(s, .5); const n0 = s.n, x0 = s.x.slice(0, n0), shots = [], before = () => shots.push(s.save());
  const S = new Stroke(s, { key: 'roccia', before }); S.dab(300, 700); for (let k = 0; k < 10; k++) { S.line(300 + 20 * k, 700, 320 + 20 * k, 700); s.step(); }
  const n1 = s.n; s.restore(shots.pop()); ok(n1 > n0 && !shots.length && s.n === n0 && x0.every((v, i) => v === s.x[i]), `annulla: un tratto intero torna indietro in un passo (${n0} -> ${n1} -> ${s.n})`);
  const b = s.bodies.find(q => q.count > 1000 && !q.star), { n } = rings(s, b, before); s.restore(shots.pop()); ok(n > 0 && s.n === n0, `annulla: toglie l’anello (${n} granelli)`);
};
// getti: `feed` finto, così il pasto è lo stesso in ogni prova
const quasar = (feed = 1e6) => { const s = mk(), h = s.addHole({ x: 0, y: 0, m: 2e7 }); return { s, h, eat: () => { h.feed = feed; } }; };
CASES['getti:pasto'] = () => {
  const s = mk(), h = spawn(s, 'buco', { x: 0, y: 0 }); spawn(s, 'stella', { x: 500, y: 0, vy: 90 }); let on = 0, top = 0, lit = 0;
  for (let i = 0; i < 30 * 60; i++) { s.step(); on += s.events.filter(e => e.type === 'jet').length; s.events.length = 0; if (h.jet) { top = Math.max(top, h.jet.now); lit++; } }
  ok(on >= 1 && on <= 2 && top > .9, `getti: divorare una stella li accende (${on} volta, potenza ${top.toFixed(2)}, per ${(lit / 60).toFixed(0)} s)`);
  const q = quasar(); q.eat(); run_(q.s, 1); ok(q.h.jet?.now > .5, 'getti: accesi mentre mangia'); run_(q.s, 14); ok(!q.h.jet, 'getti: finito il pasto si spengono del tutto');
  const g = mk(); loadScene(g, 'galassie'); let any = false; run_(g, 12, () => (any ||= g.holes.some(b => b.jet))); ok(!any && g.holes.some(b => b.feed > 0), 'getti: la sola polvere non li accende');
};
CASES['getti:spinta'] = () => {
  const { s, h, eat } = quasar(), dust = (d, a) => s.addGrain(d * Math.cos(a), d * Math.sin(a), 0, 0, 2, 6, [1, 1, 1], 0, 0, DUST);
  for (let i = 0; i < 90; i++) { eat(); s.step(); }
  const q = h.jet, a = q.A[(q.k - Math.floor(450 / jetLength(h.R) * 90) + 90) % 90];   // l'asse oscilla: questa è la direzione del plasma a quella distanza
  // sull'asse da tutti e due i lati, e di traverso
  const pts = [[450, a], [450, a + Math.PI], [450, a + Math.PI / 2]].map(q => dust(...q)), v = []; for (let i = 0; i < 20; i++) { eat(); s.step(); }
  for (const i of pts) v.push((s.x[i] * s.vx[i] + s.y[i] * s.vy[i]) / Math.hypot(s.x[i], s.y[i]));
  ok(v[0] > 60 && v[1] > 60 && v[2] < 0, `getti: spingono via lungo l'asse da entrambi i lati (${v[0].toFixed(0)} e ${v[1].toFixed(0)} u/s), di traverso si cade (${v[2].toFixed(0)})`);
  ok(s.heat[pts[0]] > .3 && s.heat[pts[2]] < .05, `getti: scaldano solo ciò che investono (${s.heat[pts[0]].toFixed(2)} contro ${s.heat[pts[2]].toFixed(2)})`);
  const far = quasar(); far.eat(); far.s.step(); const L = jetLength(far.h.R); run_(far.s, .5); const j = far.h.jet, at = x => j.P[(j.k - Math.floor(x * 90) + 90) % 90];
  ok(at(.1) > .3 && at(.8) === 0, `getti: il fronte avanza, dopo mezzo secondo non è ancora in fondo (lunghezza ${L.toFixed(0)})`);
};
CASES['getti:ombra'] = () => {
  const { s, h, eat } = quasar(); eat(); s.step(); const a = h.jet.axis, C = Math.cos(a), S = Math.sin(a);
  for (let i = 0; i < 90; i++) { eat(); s.step(); }
  const p = spawn(s, 'oceanico', { x: 420 * C, y: 420 * S, size: 900 }), n0 = s.n, back = s.addGrain(600 * C, 600 * S, 0, 0, 2, 6, [1, 1, 1], 0, 0, DUST);
  const heat = k => { const g = grains(s, p).filter(i => k * ((s.x[i] - p.x) * C + (s.y[i] - p.y) * S) > p.R * .7); return g.reduce((q, i) => q + s.heat[i], 0) / g.length; };
  for (let i = 0; i < 30; i++) { eat(); s.step(); }
  ok(heat(-1) > heat(1) * 3 && heat(-1) > .05, `getti: bruciano la faccia esposta, non quella dietro (${heat(-1).toFixed(3)} contro ${heat(1).toFixed(3)})`);
  ok(s.heat[back] < .05 && p.count > .97 * n0, `getti: dietro il pianeta si è al riparo, e il pianeta regge (${p.count} granelli su ${n0})`);
  ok(Math.min(...h.jet.wall) < 420, `getti: il disegno si ferma sull'ostacolo (${Math.min(...h.jet.wall).toFixed(0)})`);
};
CASES['getti:annulla'] = () => {
  const { s, h, eat } = quasar(); eat(); run_(s, 1); const shot = s.save(), P = h.jet.P.slice(), now = h.jet.now; run_(s, 14); s.restore(shot);
  const j = s.holes[0].jet; ok(j && j.now === now && P.every((v, i) => v === j.P[i]), 'getti: annullando tornano com’erano');
};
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
