// Materiali e scenari di partenza.
import { ROCK, STAR, DUST, ICE, orbitSpeed } from './physics.js';

export const hex = h => [1, 3, 5].map(i => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2));
export const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// Pianeti stratificati: nucleo ferroso caldo, mantello, crosta. Tagliandoli si vede l'interno.
function layered({ core, mantle, crust, patch, cap, patchAt = 0, coreHeat = 0.42 }) {
  const C = hex(core), M = hex(mantle), K = hex(crust), P = hex(patch || crust), I = cap && hex(cap);
  return seed => {
    const f = Array.from({ length: 5 }, (_, i) => [Math.sin(seed * (i + 1.3) * 12.9) * 3, 1 / (i + 1), i + 1]);
    const noise = a => f.reduce((s, [p, w, k]) => s + Math.sin(a * k + p) * w, 0);
    return (t, a, rnd) => {
      const j = 0.82 + 0.36 * rnd();
      let col, heat = 0, base = 0;
      if (t < 0.34) { col = C; base = coreHeat * (1.08 - t * 0.7); heat = base; }
      else if (t < 0.5 + 0.03 * noise(a * 2)) { col = mix(C, M, (t - .34) / .16); base = coreHeat * Math.max(0, 0.55 - (t - .34) * 3.4); heat = base; }
      else if (t < 0.8 + 0.035 * noise(a + 2)) col = mix(M, K, Math.max(0, t - .5) * 1.1);
      else { col = noise(a) > patchAt ? P : K; if (I && t > 0.88 && Math.abs(Math.sin(a)) > 0.8) col = I; }
      return { col: col.map(v => v * j), heat, base };
    };
  };
}
const starShade = tint => { const T = hex(tint); return () => (t, a, rnd) => ({ col: T.map(v => v * (0.85 + 0.3 * rnd())), heat: 1, base: 1 }); };

export const TYPES = {
  asteroide: { label: 'Asteroide', min: 12, def: 46, max: 220, grain: 2.6, density: 185, mat: ROCK, sw: ['#9a8272', '#54443c'], shade: layered({ core: '#6d5a4e', mantle: '#7e6a5c', crust: '#a08a78', patch: '#6b5950', coreHeat: 0 }) },
  ghiaccio: { label: 'Cometa', min: 12, def: 80, max: 320, grain: 2.6, density: 120, mat: ICE, sw: ['#e6f7ff', '#7fb4cc'], shade: layered({ core: '#7fa6b8', mantle: '#b4dbe8', crust: '#eefaff', patch: '#9fd0e2', coreHeat: 0 }) },
  roccioso: { label: 'Roccioso', min: 150, def: 620, max: 1600, grain: 2.6, density: 185, mat: ROCK, sw: ['#e2895a', '#7a3524'], shade: layered({ core: '#8a3a22', mantle: '#8e4630', crust: '#dc8656', patch: '#b85f3b', cap: '#f6e6d8' }) },
  oceanico: { label: 'Oceanico', min: 150, def: 720, max: 1600, grain: 2.6, density: 185, mat: ROCK, sw: ['#3f9fd0', '#1c4f7c'], shade: layered({ core: '#8c4426', mantle: '#75543f', crust: '#2c86bd', patch: '#6fa466', cap: '#f2fbff', patchAt: 0.35 }) },
  gigante: { label: 'Gigante', min: 500, def: 1100, max: 2200, grain: 3.6, density: 210, mat: ROCK, sw: ['#efcfa4', '#a5674c'], shade: layered({ core: '#94523a', mantle: '#c08a62', crust: '#f0d0a2', patch: '#d39a72', coreHeat: 0.4 }) },
  stella: { label: 'Stella', min: 500, def: 1200, max: 2400, grain: 4, density: 535, mat: STAR, sw: ['#fff0c8', '#ff9a3c'], shade: starShade('#ffc070') },
  azzurra: { label: 'Stella azzurra', min: 500, def: 1000, max: 2400, grain: 4, density: 900, mat: STAR, sw: ['#eef6ff', '#6aa8ff'], shade: starShade('#8fbcff') },
  buco: { label: 'Buco nero', hole: true, min: 3e6, def: 2e7, max: 8e7, sw: ['#000000', '#ffd9b8'] },
};

export function radiusOf(key, size) {
  const t = TYPES[key];
  return t.hole ? 25 * Math.sqrt(size / 1e7) : t.grain * Math.sqrt(size / 0.88);
}
export function massOf(key, size) { const t = TYPES[key]; return t.hole ? size : size * t.density * t.grain * t.grain; }

export function spawn(sim, key, o) {
  const t = TYPES[key];
  if (t.hole) return sim.addHole({ ...o, m: o.size ?? t.def });
  return sim.addDisc({ grain: t.grain, density: t.density, mat: t.mat, ...o, count: Math.round(o.size ?? t.def), shade: (o.tint ? starShade(o.tint) : t.shade)(sim.random() * 50) });
}

const orbit = (c, r, a, k = 1) => {
  const v = orbitSpeed(c, r) * k;
  return { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r, vx: c.vx - Math.sin(a) * v, vy: c.vy + Math.cos(a) * v };
};

function belt(sim, c, r0, r1, count, col, k = 1) {
  const C = hex(col);
  for (let i = 0; i < count; i++) {
    const r = Math.sqrt(r0 * r0 + (r1 * r1 - r0 * r0) * sim.random()), o = orbit(c, r, sim.random() * 6.2832, k), s = 1.5 + sim.random() * 1.5, j = .6 + .7 * sim.random();
    sim.addGrain(o.x, o.y, o.vx, o.vy, s, 1.5 * s * s, C.map(v => v * j), 0, 0, DUST);
  }
}

// disco di polvere sottile, dal colore interno a quello esterno; con glow > 0 è polvere di stelle, che brilla da sé.
// `free(x, y, r)`, se c'è, scarta i granelli che cadrebbero su qualcosa
export function disc(sim, c, r0, r1, count, inner, outer, { glow = 0, dir = 1, pow = .6, size = 1.5, free } = {}) {
  const A = hex(inner), B = hex(outer), R = sim.random;
  for (let i = 0; i < count; i++) {
    const u = R() ** pow, o = orbit(c, r0 + (r1 - r0) * u, R() * 6.2832, dir), s = size * (.8 + R()), j = .5 + .9 * R(), h = glow && glow * (.75 + .5 * R());
    if (free && !free(o.x, o.y, s)) continue;
    sim.addGrain(o.x, o.y, o.vx, o.vy, s, 1.5 * s * s, mix(A, B, u).map(v => v * j), h, h, DUST);
  }
}
// Moto di due corpi: posizione e velocità relative a distanza d, in avvicinamento lungo l'orbita di massa totale M,
// distanza minima rp e semiasse 1/ia (0 parabola, negativo iperbole)
function approach(M, rp, ia, d, a) {
  const vt = Math.sqrt(M * rp * (2 - rp * ia)) / d, vr = -Math.sqrt(Math.max(0, M * (2 / d - ia) - vt * vt)), c = Math.cos(a), s = Math.sin(a);
  return { x: d * c, y: d * s, vx: vr * c - vt * s, vy: vr * s + vt * c };
}

export const SCENES = {
  sistema: {
    label: 'Sistema', hint: 'Una stella, quattro pianeti, una fascia di asteroidi.', view: 2250, key: 0.25,
    build(sim) {
      const s = spawn(sim, 'stella', { x: 0, y: 0, size: 1500, spin: 0.12, name: 'Elia' });
      spawn(sim, 'roccioso', { ...orbit(s, 390, 2.5), size: 260, spin: 0.5, density: 300 });
      const b = spawn(sim, 'oceanico', { ...orbit(s, 880, 0.45), size: 700, spin: 0.35, density: 300 });
      spawn(sim, 'asteroide', { ...orbit(b, 165, 1.9, -1), size: 60 });
      belt(sim, s, 540, 610, 800, '#a8907c');
      const g = spawn(sim, 'gigante', { ...orbit(s, 1640, 3.5), size: 1150, spin: 0.35 });
      belt(sim, g, 185, 245, 800, '#e8d6bc');
      spawn(sim, 'ghiaccio', { ...orbit(s, 1230, 5.5, 1.02), size: 110 });
    },
  },
  roche: {
    label: 'Limite di Roche', hint: 'Una luna scende troppo vicino al gigante e la marea la sbriciola in un anello.', view: 1000, key: 1,
    build(sim) {
      const g = spawn(sim, 'gigante', { x: 0, y: 0, size: 2200, spin: 0.3, density: 420 });
      spawn(sim, 'ghiaccio', { ...orbit(g, 560, 3.6, 0.63), size: 620, density: 60 });
      spawn(sim, 'roccioso', { ...orbit(g, 760, 0.2), size: 240 });
    },
  },
  impatto: {
    label: 'Impatto', hint: 'Due mondi in rotta di collisione radente.', view: 900, key: 1,
    build(sim) {
      spawn(sim, 'oceanico', { x: 90, y: 30, vx: -14, vy: -6, size: 1600, spin: 0.2 });
      spawn(sim, 'roccioso', { x: -430, y: -130, vx: 120, vy: 18, size: 800, spin: -0.2 });
      spawn(sim, 'asteroide', { x: 420, y: 60, vx: -20, vy: 95, size: 70 });
    },
  },
  valzer: {
    label: 'Valzer', hint: 'Due stelle quasi a contatto si scambiano materia mentre danzano.', view: 1300, key: 0.15,
    build(sim) {
      const A = massOf('stella', 1300), B = massOf('azzurra', 700), M = A + B, d = 400, v = Math.sqrt(M / d) * 0.95;
      spawn(sim, 'stella', { x: -d * B / M, y: 0, vx: 0, vy: -v * B / M, size: 1300, spin: 0.55 });
      spawn(sim, 'azzurra', { x: d * A / M, y: 0, vx: 0, vy: v * A / M, size: 700, spin: 0.55 });
      const c = { x: 0, y: 0, vx: 0, vy: 0, m: M };
      spawn(sim, 'roccioso', { ...orbit(c, 1000, 1.2), size: 420 });
      spawn(sim, 'oceanico', { ...orbit(c, 1300, 4), size: 500 });
      belt(sim, c, 740, 860, 500, '#93a4b5');
    },
  },
  orizzonte: {
    label: 'Orizzonte', hint: 'Una stella sfiora un buco nero e viene srotolata in un filo di luce.', view: 1300, key: 0.35,
    build(sim) {
      const h = spawn(sim, 'buco', { x: 0, y: 0, size: 4.5e7, name: 'Nyx' });
      spawn(sim, 'stella', { ...orbit(h, 640, 3.5, 0.6), size: 1500, density: 160 });
      belt(sim, h, 150, 270, 900, '#d8a07a');
      spawn(sim, 'oceanico', { ...orbit(h, 1050, 0.6), size: 600 });
    },
  },
  galassie: {
    label: 'Galassie', hint: 'Due galassie si sfiorano: la marea ne strappa bracci e ponti di stelle.', view: 2700, key: 0.1,
    build(sim) {
      const m = 2.6e7, M = 2 * m, o = approach(M, 760, 1 / 1500, 1750, 2.6);
      const a = spawn(sim, 'buco', { x: o.x / 2, y: o.y / 2, vx: o.vx / 2, vy: o.vy / 2, size: m, name: 'Aurea' });
      const b = spawn(sim, 'buco', { x: -o.x / 2, y: -o.y / 2, vx: -o.vx / 2, vy: -o.vy / 2, size: m, name: 'Celeste' });
      disc(sim, a, 190, 640, 3600, '#ffd9a0', '#ff6a4a', { glow: .68 });
      disc(sim, b, 190, 640, 3600, '#e6f0ff', '#4a86ff', { glow: .68 });
    },
  },
  genesi: {
    label: 'Genesi', hint: 'Un disco di ghiaia attorno a una giovane stella: guarda nascere i pianeti.', view: 2700, key: 0.12,
    build(sim) {
      const s = spawn(sim, 'stella', { x: 0, y: 0, size: 1300, spin: 0.2, name: 'Alba' }), R = sim.random, C = ['#d9905e', '#a88468', '#8fb4c4'].map(hex);
      for (let i = 0; i < 4200; i++) {
        const u = R(), o = orbit(s, Math.sqrt(420 ** 2 + (1180 ** 2 - 420 ** 2) * u), R() * 6.2832), g = 2.6 * (.85 + .3 * R()), j = .7 + .6 * R();
        sim.addGrain(o.x, o.y, o.vx, o.vy, g, 110 * g * g, mix(u < .5 ? C[0] : C[1], u < .5 ? C[1] : C[2], (u * 2) % 1).map(v => v * j), .1, .3, ROCK);
      }
    },
  },
  supernova: {
    label: 'Supernova', hint: 'La stella azzurra ha i secondi contati. I suoi pianeti anche.', view: 2500, key: 0.12,
    build(sim) {
      const s = spawn(sim, 'azzurra', { x: 0, y: 0, size: 2000, spin: 0.25, name: 'Vega' });
      spawn(sim, 'roccioso', { ...orbit(s, 480, 0.6), size: 300, density: 300 });
      spawn(sim, 'oceanico', { ...orbit(s, 760, 2.7), size: 620, density: 300 });
      const g = spawn(sim, 'gigante', { ...orbit(s, 1130, 5.2), size: 1000 });
      belt(sim, g, 175, 230, 700, '#e8d6bc');
      spawn(sim, 'ghiaccio', { ...orbit(s, 1020, 1.4), size: 260 });
      sim.plan.push({ in: 6, run(w) {
        const b = w.bodies.find(q => q.name === 'Vega'); if (!b) return;
        w.explode(b, b.x, b.y, 1.5);
        w.addHole({ x: b.x, y: b.y, vx: b.vx, vy: b.vy, m: 4e6, name: 'Resto di Vega' });
      } });
    },
  },
  abbraccio: {
    label: 'Abbraccio', hint: 'Due buchi neri spiraleggiano fino a fondersi, scuotendo lo spazio.', view: 2250, key: 0.1,
    build(sim) {
      const A = 3e7, B = 2.2e7, M = A + B, d = 415, v = Math.sqrt(M / d);
      spawn(sim, 'buco', { x: -d * B / M, y: 0, vx: 0, vy: -v * B / M, size: A, name: 'Erebo' });
      spawn(sim, 'buco', { x: d * A / M, y: 0, vx: 0, vy: v * A / M, size: B, name: 'Notte' });
      disc(sim, { x: 0, y: 0, vx: 0, vy: 0, m: M }, 760, 1250, 5200, '#fff0d8', '#b04a7a', { glow: .66, pow: .8 });
    },
  },
  otto: {
    label: 'Otto', hint: 'Tre stelle uguali si inseguono lungo un otto: una coreografia esatta, e fragile.', view: 1500, key: 0.1,
    build(sim) {
      const size = 620, S = { size, grain: 3.6, density: 1400 }, m = size * 1400 * 3.6 ** 2, L = 640, V = Math.sqrt(m / L), x = .97000436 * L, y = -.24308753 * L, u = .466203685 * V, v = .43236573 * V;
      spawn(sim, 'stella', { ...S, x, y, vx: u, vy: v, tint: '#ffb45a', name: 'Aglaia' });
      spawn(sim, 'stella', { ...S, x: -x, y: -y, vx: u, vy: v, tint: '#7fb2ff', name: 'Talia' });
      spawn(sim, 'stella', { ...S, x: 0, y: 0, vx: -2 * u, vy: -2 * v, tint: '#ff7f96', name: 'Eufrosine' });
    },
  },
  carillon: {
    label: 'Carillon', hint: 'Cinque pianeti, ognuno con l’anno doppio del precedente. Ascoltali: ciascuno è una nota.', view: 4300, key: 0.2,
    build(sim) {
      const s = spawn(sim, 'azzurra', { x: 0, y: 0, size: 1700, spin: 0.1, tint: '#ffb070', name: 'Lira' });
      // leggeri: più pesanti, si disturberebbero fino a scontrarsi. Tutti di roccia: il ghiaccio, così vicino, si consumerebbe
      [['roccioso', 70, 330], ['ghiaccio', 120, 200], ['oceanico', 220, 150], ['roccioso', 360, 120], ['gigante', 460, 60]]
        .forEach(([k, size, density], i) => spawn(sim, k, { ...orbit(s, 320 * 2 ** (i * 2 / 3), 1.57 - i * 2.4), size, spin: .4, density, mat: ROCK }));
    },
  },
  perle: {
    label: 'Filo di perle', hint: 'Una cometa spezzata cade sul gigante, un frammento dopo l’altro.', view: 1700, key: 0.8,
    build(sim) {
      const g = spawn(sim, 'gigante', { x: 0, y: 0, size: 2200, spin: 0.25, density: 300, name: 'Giove' });
      // la stessa traiettoria percorsa a ritroso dal punto più basso: ogni frammento la occupa a un istante diverso
      let x = 100, y = 0, vx = 0, vy = Math.sqrt(2 * g.m / 100), t = 0; const h = -1 / 480;
      for (let i = 0; i < 15; i++) {
        for (const T = 2.6 + i * .8; t < T; t -= h) { const r = Math.hypot(x, y), k = -g.m / r ** 3 * h; vx += x * k; vy += y * k; x += vx * h; y += vy * h; }
        const c = Math.cos(2.5), s = Math.sin(2.5);
        spawn(sim, 'ghiaccio', { x: x * c - y * s, y: x * s + y * c, vx: vx * c - vy * s, vy: vx * s + vy * c, size: 55 + 75 * sim.random(), density: 40 });
      }
      spawn(sim, 'roccioso', { ...orbit(g, 640, 3.2), size: 260 });
    },
  },
  intruso: {
    label: 'L’intruso', hint: 'Un buco nero vagante attraversa un sistema tranquillo.', view: 3300, key: 0.22,
    build(sim) {
      const s = spawn(sim, 'stella', { x: 0, y: 0, size: 1500, spin: 0.12, name: 'Elia' });
      spawn(sim, 'roccioso', { ...orbit(s, 400, 1.2), size: 280, density: 300 });
      spawn(sim, 'oceanico', { ...orbit(s, 700, 4.4), size: 560, density: 300 });
      belt(sim, s, 850, 1020, 2200, '#b09a86');
      const g = spawn(sim, 'gigante', { ...orbit(s, 1280, 3.0), size: 900 });
      belt(sim, g, 165, 215, 600, '#e8d6bc');
      const m = 3.2e7; spawn(sim, 'buco', { ...approach(s.m + m, 520, -1 / 2600, 2500, 0.5), size: m, name: 'Straniero' });
    },
  },
  girandola: {
    label: 'Girandola', hint: 'Trentasei comete a spirale convergono su un mondo d’acqua.', view: 1700, key: 0.9,
    build(sim) {
      const p = spawn(sim, 'oceanico', { x: 0, y: 0, size: 1600, spin: 0.4, density: 420, name: 'Talassa' });
      for (let ring = 0; ring < 6; ring++) for (let k = 0; k < 6; k++) {
        const r = 430 + ring * 140, a = k * Math.PI / 3 + ring * .3, o = approach(p.m, 60 + 8 * ring, 0, r, a);
        spawn(sim, k % 2 ? 'ghiaccio' : 'asteroide', { ...o, size: 46 + 6 * ring });
      }
    },
  },
  anelli: {
    label: 'Signore degli anelli', hint: 'Un pianeta errante sta per attraversare gli anelli.', view: 1500, key: 1,
    build(sim) {
      const g = spawn(sim, 'gigante', { x: 0, y: 0, size: 2000, spin: 0.35, density: 330, name: 'Saturno' });
      for (const [r0, r1, n, a, b] of [[225, 300, 900, '#8d7a68', '#cbb394'], [308, 420, 2000, '#f2dfbd', '#d9b98c'], [438, 520, 1400, '#c9b7a4', '#9fb0b8'], [548, 560, 300, '#e6f4ff', '#cfe6f2']]) disc(sim, g, r0, r1, n, a, b, { pow: .9, size: 1.3 });
      spawn(sim, 'ghiaccio', { ...orbit(g, 429, 0.4), size: 16, density: 300 });
      spawn(sim, 'ghiaccio', { ...orbit(g, 660, 3.9), size: 90 });
      spawn(sim, 'roccioso', { ...approach(g.m, 370, 0, 1000, 2.4), size: 380, density: 420, name: 'Errante' });
    },
  },
  chiome: {
    label: 'Chiome', hint: 'Tre comete si tuffano verso la stella: la luce ne scioglie il ghiaccio e ne soffia via la coda.', view: 2300, key: 0.12,
    build(sim) {
      const s = spawn(sim, 'stella', { x: 0, y: 0, size: 1500, spin: 0.12, name: 'Berenice' });
      spawn(sim, 'roccioso', { ...orbit(s, 640, 4.9), size: 260, spin: 0.5, density: 300 });
      // angoli scelti perché le comete non si incontrino: distanza minima, semiasse, distanza di partenza, angolo, granelli
      for (const [rp, a, d, w, size] of [[380, 900, 900, 2.5, 150], [420, 1000, 1300, 1.2, 220], [450, 1300, 1900, 5, 180]]) spawn(sim, 'ghiaccio', { ...approach(s.m, rp, 1 / a, d, w), size });
    },
  },
  vuoto: { label: 'Vuoto', hint: 'Spazio libero. Comincia tu.', view: 1100, key: 1, build() {} },
};

export function loadScene(sim, key) {
  sim.clear(); SCENES[key].build(sim);
  // baricentro fermo al centro: la scena non scivola via
  let M = 0, X = 0, Y = 0, U = 0, V = 0;
  const add = (m, x, y, u, v) => { M += m; X += m * x; Y += m * y; U += m * u; V += m * v; };
  for (let i = 0; i < sim.n; i++) add(sim.m[i], sim.x[i], sim.y[i], sim.vx[i], sim.vy[i]);
  for (const h of sim.holes) add(h.m, h.x, h.y, h.vx, h.vy);
  if (M) {
    for (let i = 0; i < sim.n; i++) { sim.x[i] -= X / M; sim.y[i] -= Y / M; sim.px[i] = sim.x[i]; sim.py[i] = sim.y[i]; sim.vx[i] -= U / M; sim.vy[i] -= V / M; }
    for (const h of sim.holes) { h.x = h.px = h.x - X / M; h.y = h.py = h.y - Y / M; h.vx -= U / M; h.vy -= V / M; }
  }
  sim.cluster(); sim.updateBodies();
}
