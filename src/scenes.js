// Materiali e scenari di partenza.
import { ROCK, STAR, DUST, orbitSpeed } from './physics.js';

const hex = h => [1, 3, 5].map(i => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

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
  ghiaccio: { label: 'Cometa', min: 12, def: 80, max: 320, grain: 2.6, density: 120, mat: ROCK, sw: ['#e6f7ff', '#7fb4cc'], shade: layered({ core: '#7fa6b8', mantle: '#b4dbe8', crust: '#eefaff', patch: '#9fd0e2', coreHeat: 0 }) },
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
  return sim.addDisc({ grain: t.grain, density: t.density, mat: t.mat, ...o, count: Math.round(o.size ?? t.def), shade: t.shade(sim.random() * 50) });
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
