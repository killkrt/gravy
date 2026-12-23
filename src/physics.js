// Motore fisico: ogni corpo è un mucchio di granelli tenuti insieme solo dalla propria gravità.
//  - gravità: quadtree Barnes-Hut, valutato una volta per foglia con sviluppo al primo ordine
//  - contatti: Position Based Dynamics a sottopassi, con attrito e rotazione dei granelli
//  - corpi: componenti connesse del grafo dei contatti, con identità stabile nel tempo
//  - getti: un buco nero che divora in fretta spara due fasci di plasma, che spingono e scaldano ciò che incontrano
//  - luce: le stelle scaldano le facce esposte; il ghiaccio sublima in vapore, che la luce spinge via (code delle comete)

export const WORLD = 6400;            // semilato del dominio simulato
export const DT = 1 / 60;
// La polvere di anelli e fasce (DUST) non urta sé stessa, solo i corpi. Il ghiaccio (ICE) è roccia che sublima alla luce;
// il vapore (GAS) non urta nulla e svanisce: il suo `base` è la vita che gli resta, da 1 a 0.
export const ROCK = 0, STAR = 1, DUST = 2, ICE = 3, GAS = 4;

const CELL = 12;
const GRID = Math.ceil((2 * WORLD + 200) / CELL);
const GRID_OFF = WORLD + 100;
const LEAF = 12;
const INV_THETA = 1.7;
const SOFT2 = 6;
const HOLE_SOFT = 0.3;                // ammorbidimento dei buchi neri, in unità di R²
const SUB = 4;
const HEAT_PER_V2 = 5.2e-5;
const V_MAX = 1500;
const GW = 1e-14;                     // onde gravitazionali: quanta energia perdono due buchi neri in orbita reciproca

// Luce: il flusso è massa della stella / distanza², come la gravità. Nel Sistema vale 84 sul primo pianeta e 8 sulla cometa.
const RAYS = 4096;                    // risoluzione angolare delle ombre attorno a ogni stella
const SUNS = 4;
const WARM = 0.03;                    // calore di equilibrio di una faccia illuminata, per radice del flusso
const SNOW = 4;                       // sotto questo flusso il ghiaccio non sublima
const PUFF = 0.01;                    // frazione di massa che un granello perde a ogni sbuffo
const PUSH = 14;                      // spinta della luce sul vapore, per radice del flusso
const GAS_MAX = 1500;

// Getti: li accende la massa inghiottita al secondo. Un pasto vero ne dà fra 4e4 e 6e6, la polvere degli anelli meno di 2e3.
export const JET_N = 90, JET_BINS = 12;   // passi di storia lungo un getto, e settori della sua larghezza in cui si cerca il primo ostacolo
const MEAL = 1.5;                     // secondi su cui si misura il pasto
const JET_LO = 1.2e4, JET_HI = 2.5e5; // massa al secondo: sotto la prima niente getto, dalla seconda in su è al massimo
const JET_SHADE = 60;                 // granelli che servono a un corpo per fare ombra: i frammenti sono solo spazzati via
const JET_PUSH = 900;                 // accelerazione alla base del getto
export const jetLength = R => clamp(24 * R, 500, 1600);
export const jetWidth = (R, d) => 0.45 * R + 0.07 * d;   // semilarghezza a distanza d

const STATE = ['x', 'y', 'px', 'py', 'vx', 'vy', 'w', 'r', 'm', 'heat', 'base', 'cr', 'cg', 'cb', 'mat', 'nc', 'body', 'lit', 'lx', 'ly'];

const SYL_A = ['Ka', 'Ve', 'Or', 'Ny', 'Tha', 'Li', 'Es', 'Mi', 'Ur', 'Ca', 'Zo', 'Ae', 'Bel', 'Sa', 'Ira', 'Do'];
const SYL_B = ['ra', 'lo', 'mi', 'the', 'ssa', 'ne', 'ri', 'du', 'va', 'li', 'xo', 'na'];
const SYL_C = ['s', 'n', 'a', 'r', 'e', 'is', 'on', 'ia', 'us', 'o'];

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeName(id) {
  const r = rng(id * 7919 + 13);
  const pick = a => a[(r() * a.length) | 0];
  return pick(SYL_A) + pick(SYL_B) + pick(SYL_C);
}

export class Sim {
  constructor(max = 16000) {
    this.max = max;
    const f64 = () => new Float64Array(max), f32 = () => new Float32Array(max);
    this.x = f64(); this.y = f64();         // posizione
    this.px = f64(); this.py = f64();       // posizione a inizio passo (interpolazione)
    this.ox = f64(); this.oy = f64();       // posizione a inizio sottopasso
    this.vx = f64(); this.vy = f64();
    this.ax = f64(); this.ay = f64();
    this.w = f64();                         // rotazione propria del granello
    this.r = f64(); this.m = f64();
    this.heat = f32(); this.base = f32();   // calore, e calore di equilibrio quando è sepolto
    this.cr = f32(); this.cg = f32(); this.cb = f32();
    this.lit = f32(); this.lx = f32(); this.ly = f32();   // luce ricevuta: flusso, e flusso con la direzione
    this.depth = new Float32Array(RAYS);
    this.wall = new Float32Array(2 * JET_BINS); this.jc = new Float64Array(JET_N); this.js = new Float64Array(JET_N);
    this.mat = new Uint8Array(max);
    this.nc = new Uint8Array(max);          // contatti nell'ultimo sottopasso
    this.dead = new Uint8Array(max);
    this.body = new Int32Array(max).fill(-1);

    this.head = new Int32Array(GRID * GRID).fill(-1);
    this.used = new Int32Array(max); this.nu = 0;   // celle occupate: si azzerano solo quelle, il costo non dipende da WORLD
    this.next = new Int32Array(max);
    const mp = max * 9;
    this.maxPairs = mp;
    this.pa = new Int32Array(mp); this.pb = new Int32Array(mp);
    this.lam = new Float64Array(mp);

    const mn = max * 3;
    this.tx = new Float64Array(mn); this.ty = new Float64Array(mn); this.tm = new Float64Array(mn);
    this.ts = new Float64Array(mn); this.tl = new Float64Array(mn);
    this.tskip = new Int32Array(mn); this.t0 = new Int32Array(mn); this.t1 = new Int32Array(mn);
    this.ord = new Int32Array(max); this.tmp = new Int32Array(max);
    this.sx = f64(); this.sy = f64(); this.sm = f64();
    this.gx = f64(); this.gy = f64();       // posizioni previste a metà passo, usate dalla gravità
    this.tq = new Float64Array(mn);
    this.near = new Int32Array(mn);

    this.parent = new Int32Array(max);
    this.cnt = new Int32Array(max);
    this.slot = new Int32Array(max);

    this.nextId = 1;
    this.random = Math.random;
    this.clear();
  }

  clear() {
    this.n = 0; this.np = 0; this.nn = 0;
    this.holes = []; this.bodies = []; this.shocks = [];
    this.events = [];
    this.plan = [];                         // colpi di scena degli scenari: { in: secondi mancanti, run(sim) }
    this.time = 0; this.steps = 0; this.lost = 0; this.gas = 0;
    this.dead.fill(0); this.body.fill(-1);
  }

  // ---------------------------------------------------------------- creazione

  addGrain(x, y, vx, vy, r, m, col, heat, base, mat) {
    if (this.n >= this.max) return -1;
    const i = this.n++;
    this.x[i] = this.px[i] = this.ox[i] = x; this.y[i] = this.py[i] = this.oy[i] = y;
    this.vx[i] = vx; this.vy[i] = vy; this.ax[i] = this.ay[i] = this.w[i] = 0;
    this.r[i] = r; this.m[i] = m; this.heat[i] = heat; this.base[i] = base;
    this.cr[i] = col[0]; this.cg[i] = col[1]; this.cb[i] = col[2];
    this.mat[i] = mat; this.nc[i] = 6; this.dead[i] = 0; this.body[i] = -1;
    this.lit[i] = this.lx[i] = this.ly[i] = 0;
    return i;
  }

  newBody(name) {
    const id = this.nextId++;
    return {
      id, name: name || makeName(id), alive: true, hole: false, m: 0, x: 0, y: 0, vx: 0, vy: 0,
      count: 0, R: 0, spin: 0, heat: 0, star: 0, ice: 0, trail: [], born: this.time,
    };
  }

  // shade(t, ang, rnd) -> { col, heat, base }   t = distanza dal centro in [0,1]
  addDisc({ x, y, vx = 0, vy = 0, count, grain = 2.6, density = 185, mat = ROCK, spin = 0, shade, name }) {
    count = Math.min(count, this.max - this.n);
    if (count < 1) return null;
    const rnd = this.random;
    const s = grain * 2.0, h = s * 0.8660254;
    const lim = Math.ceil(Math.sqrt(count)) + 3;
    const pts = [];
    const jx = (rnd() - .5) * s, jy = (rnd() - .5) * h;
    for (let j = -lim; j <= lim; j++) for (let i = -lim; i <= lim; i++) {
      const X = (i + (j & 1) * 0.5) * s + jx, Y = j * h + jy;
      pts.push([X, Y, X * X + Y * Y]);
    }
    pts.sort((a, b) => a[2] - b[2]);
    const R = Math.sqrt(pts[count - 1][2]) + 1e-6;
    let mx = 0, my = 0;
    for (let k = 0; k < count; k++) { mx += pts[k][0] / count; my += pts[k][1] / count; }
    for (let k = 0; k < count; k++) { pts[k][0] -= mx; pts[k][1] -= my; }
    const rot = rnd() * 6.283, c = Math.cos(rot), sn = Math.sin(rot);
    const b = this.newBody(name);
    const slot = this.bodies.push(b) - 1;
    for (let k = 0; k < count; k++) {
      const X = pts[k][0] * c - pts[k][1] * sn, Y = pts[k][0] * sn + pts[k][1] * c;
      const t = Math.sqrt(pts[k][2]) / R;
      const g = shade(t, Math.atan2(Y, X), rnd);
      const r = grain * (0.9 + 0.2 * rnd());
      const i = this.addGrain(x + X, y + Y, vx - spin * Y, vy + spin * X, r, density * r * r, g.col, g.heat, g.base, mat);
      this.w[i] = spin; this.body[i] = slot;
    }
    this.updateBodies();
    return b;
  }

  addHole({ x, y, vx = 0, vy = 0, m, name }) {
    const h = this.newBody(name);
    Object.assign(h, { hole: true, x, y, px: x, py: y, vx, vy, ax: 0, ay: 0, m, R: holeRadius(m), count: 0, heat: 0, feed: 0, jet: null });
    this.holes.push(h);
    return h;
  }

  // ------------------------------------------------------------------ gravità

  _build(s, e, cx, cy, hs, depth) {
    const id = this.nn++, { ord, tmp, gx: x, gy: y, m, tx, ty, tm, tq } = this;
    this.ts[id] = hs * 2;
    if (e - s <= LEAF || depth > 24) {
      let M = 0, X = 0, Y = 0;
      for (let k = s; k < e; k++) { const i = ord[k]; M += m[i]; X += m[i] * x[i]; Y += m[i] * y[i]; }
      X /= M; Y /= M;
      let l = 0, q2 = 0;
      for (let k = s; k < e; k++) { const i = ord[k], dx = x[i] - X, dy = y[i] - Y, d = dx * dx + dy * dy; q2 += m[i] * d; if (d > l) l = d; }
      tq[id] = 0.75 * q2 / M;
      tx[id] = X; ty[id] = Y; tm[id] = M; this.tl[id] = Math.sqrt(l);
      this.t0[id] = s; this.t1[id] = e; this.tskip[id] = this.nn;
      return id;
    }
    this.t0[id] = -1;
    // partizione stabile nei quattro quadranti
    let c0 = 0, c1 = 0, c2 = 0, c3 = 0;
    for (let k = s; k < e; k++) {
      const i = ord[k];
      if (y[i] < cy) { if (x[i] < cx) c0++; else c1++; } else if (x[i] < cx) c2++; else c3++;
    }
    let o0 = s, o1 = s + c0, o2 = o1 + c1, o3 = o2 + c2;
    for (let k = s; k < e; k++) tmp[k] = ord[k];
    for (let k = s; k < e; k++) {
      const i = tmp[k];
      if (y[i] < cy) { if (x[i] < cx) ord[o0++] = i; else ord[o1++] = i; } else if (x[i] < cx) ord[o2++] = i; else ord[o3++] = i;
    }
    const q = hs / 2;
    let M = 0, X = 0, Y = 0, a = s;
    const kids = [-1, -1, -1, -1], cs = [c0, c1, c2, c3];
    for (let g = 0; g < 4; g++) if (cs[g]) {
      const ch = kids[g] = this._build(a, a + cs[g], g & 1 ? cx + q : cx - q, g & 2 ? cy + q : cy - q, q, depth + 1);
      M += tm[ch]; X += tm[ch] * tx[ch]; Y += tm[ch] * ty[ch]; a += cs[g];
    }
    X /= M; Y /= M;
    let q2 = 0;
    for (const ch of kids) if (ch >= 0) { const dx = tx[ch] - X, dy = ty[ch] - Y; q2 += tm[ch] * (tq[ch] / 0.75 + dx * dx + dy * dy); }
    tx[id] = X; ty[id] = Y; tm[id] = M; tq[id] = 0.75 * q2 / M; this.tskip[id] = this.nn;
    return id;
  }

  // albero sui granelli spostati di `lead` secondi lungo la loro velocità
  _tree(lead) {
    const { n, gx: x, gy: y, m, ord, sx, sy, sm } = this;
    this.nn = 0;
    if (!n) return;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < n; i++) {
      x[i] = this.x[i] + this.vx[i] * lead; y[i] = this.y[i] + this.vy[i] * lead;
      ord[i] = i;
      if (x[i] < x0) x0 = x[i]; if (x[i] > x1) x1 = x[i];
      if (y[i] < y0) y0 = y[i]; if (y[i] > y1) y1 = y[i];
    }
    this._build(0, n, (x0 + x1) / 2, (y0 + y1) / 2, Math.max(x1 - x0, y1 - y0) / 2 + 1, 0);
    for (let k = 0; k < n; k++) { const i = ord[k]; sx[k] = x[i]; sy[k] = y[i]; sm[k] = m[i]; }
  }

  gravity(lead = 0) {
    const { n, gx: x, gy: y, m, tq, ax, ay, ord, sx, sy, sm, tx, ty, tm, ts, tl, tskip, t0, t1, near, holes } = this;
    for (const h of holes) { h.ax = 0; h.ay = 0; }
    this._tree(lead);
    if (n) {
      const nn = this.nn;
      for (let L = 0; L < nn; L++) {
        if (t0[L] < 0) continue;
        const lx = tx[L], ly = ty[L], lr = tl[L];
        let a0 = 0, b0 = 0, jxx = 0, jxy = 0, jyy = 0, nnear = 0, k = 0;
        while (k < nn) {
          const dx = tx[k] - lx, dy = ty[k] - ly, d2 = dx * dx + dy * dy, reach = ts[k] * INV_THETA + lr * 2.2;
          if (d2 > reach * reach) {
            const i2 = 1 / (d2 + SOFT2), i3 = tm[k] * i2 * Math.sqrt(i2) * (1 + tq[k] * i2), i5 = 3 * i3 * i2;
            a0 += dx * i3; b0 += dy * i3;
            jxx += dx * dx * i5 - i3; jxy += dx * dy * i5; jyy += dy * dy * i5 - i3;
            k = tskip[k];
          } else { if (t0[k] >= 0) near[nnear++] = k; k++; }
        }
        for (let p = t0[L], pe = t1[L]; p < pe; p++) {
          const X = sx[p], Y = sy[p], ex = X - lx, ey = Y - ly;
          let gx = a0 + jxx * ex + jxy * ey, gy = b0 + jxy * ex + jyy * ey;
          for (let q = 0; q < nnear; q++) {
            const c = near[q];
            for (let j = t0[c], je = t1[c]; j < je; j++) {
              const dx = sx[j] - X, dy = sy[j] - Y, i2 = 1 / (dx * dx + dy * dy + SOFT2), i3 = sm[j] * i2 * Math.sqrt(i2);
              gx += dx * i3; gy += dy * i3;
            }
          }
          const i = ord[p]; ax[i] = gx; ay[i] = gy;
        }
      }
    }
    // l'albero non è simmetrico: toglie la forza netta spuria che farebbe derivare il sistema
    let FX = 0, FY = 0, MM = 0;
    for (let i = 0; i < n; i++) { FX += m[i] * ax[i]; FY += m[i] * ay[i]; MM += m[i]; }
    if (MM) { FX /= MM; FY /= MM; for (let i = 0; i < n; i++) { ax[i] -= FX; ay[i] -= FY; } }
    if (this.gas) this._blow();
    for (const h of holes) {
      const s2 = h.R * h.R * HOLE_SOFT;
      for (let i = 0; i < n; i++) {
        const dx = h.x - x[i], dy = h.y - y[i], i2 = 1 / (dx * dx + dy * dy + s2), k = i2 * Math.sqrt(i2);
        ax[i] += dx * k * h.m; ay[i] += dy * k * h.m;
        h.ax -= dx * k * m[i]; h.ay -= dy * k * m[i];
      }
      for (const o of holes) if (o !== h) {
        const dx = o.x - h.x, dy = o.y - h.y, i2 = 1 / (dx * dx + dy * dy + 100), k = o.m * i2 * Math.sqrt(i2);
        h.ax += dx * k; h.ay += dy * k;
      }
    }
  }

  // ----------------------------------------------------------------- contatti

  findPairs(dt) {
    const { n, x, y, vx, vy, r, mat, head, next, used, pa, pb, maxPairs } = this;
    for (let k = 0; k < this.nu; k++) head[used[k]] = -1;
    let np = 0, nu = 0;
    for (let i = 0; i < n; i++) {
      if (mat[i] === GAS) continue;
      const gx = ((x[i] + GRID_OFF) / CELL) | 0, gy = ((y[i] + GRID_OFF) / CELL) | 0;
      const X = x[i], Y = y[i], ri = r[i], dust = mat[i] === DUST;
      for (let cy = gy - 1; cy <= gy + 1; cy++) for (let cx = gx - 1; cx <= gx + 1; cx++) {
        if (cx < 0 || cy < 0 || cx >= GRID || cy >= GRID) continue;
        for (let j = head[cy * GRID + cx]; j >= 0; j = next[j]) {
          if (dust && mat[j] === DUST) continue;
          const dx = x[j] - X, dy = y[j] - Y, d2 = dx * dx + dy * dy;
          if (d2 > 200) continue;
          const reach = ri + r[j] + 0.6 + (Math.abs(vx[j] - vx[i]) + Math.abs(vy[j] - vy[i])) * dt;
          if (d2 < reach * reach && np < maxPairs) { pa[np] = i; pb[np++] = j; }
        }
      }
      if (gx >= 0 && gy >= 0 && gx < GRID && gy < GRID) { const c = gy * GRID + gx; next[i] = head[c]; head[c] = i; used[nu++] = c; }
    }
    this.np = np; this.nu = nu;
  }

  _contacts(h, sub) {
    const { n, np, x, y, ox, oy, vx, vy, ax, ay, w, r, m, pa, pb, lam, nc, heat, mat } = this;
    const ih = 1 / h;
    for (let i = 0; i < n; i++) {
      vx[i] += ax[i] * h; vy[i] += ay[i] * h;
      ox[i] = x[i]; oy[i] = y[i];
      x[i] += vx[i] * h; y[i] += vy[i] * h;
    }
    nc.fill(0, 0, n);
    const fwd = sub & 1;
    for (let q = 0; q < np; q++) {
      const k = fwd ? q : np - 1 - q;
      const i = pa[k], j = pb[k], dx = x[j] - x[i], dy = y[j] - y[i], sum = r[i] + r[j], d2 = dx * dx + dy * dy;
      if (d2 >= sum * sum) { lam[k] = 0; continue; }
      const d = Math.sqrt(d2);
      // la correzione agisce lungo la congiungente di INIZIO sottopasso: solo così conserva il momento angolare
      let ux = ox[j] - ox[i], uy = oy[j] - oy[i];
      const dl = Math.sqrt(ux * ux + uy * uy) + 1e-9; ux /= dl; uy /= dl;
      const wi = 1 / m[i], wj = 1 / m[j], W = wi + wj;
      let c = (sum - d) * 0.92; const cm = sum * 0.16; if (c > cm) c = cm;
      const l = c / W;
      x[i] -= ux * l * wi; y[i] -= uy * l * wi; x[j] += ux * l * wj; y[j] += uy * l * wj;
      lam[k] = l; nc[i]++; nc[j]++;
      const vn = (vx[j] - vx[i]) * ux + (vy[j] - vy[i]) * uy;
      if (vn < -22) {                       // urto vero, non assestamento: l'energia persa diventa calore
        const q2 = (vn + 22) * (vn + 22) * HEAT_PER_V2, fi = wi / W;
        heat[i] = Math.min(1.9, heat[i] + q2 * fi); heat[j] = Math.min(1.9, heat[j] + q2 * (1 - fi));
        if (vn < -80 && this.sparks < 40 && this.random() < 0.12) {
          this.sparks++;
          this.events.push({ type: 'spark', x: x[i] + ux * r[i], y: y[i] + uy * r[i], vx: (vx[i] + vx[j]) / 2, vy: (vy[i] + vy[j]) / 2, s: -vn });
        }
      }
    }
    for (let i = 0; i < n; i++) { vx[i] = (x[i] - ox[i]) * ih; vy[i] = (y[i] - oy[i]) * ih; }
    const cond = 1.6 * h;
    for (let q = 0; q < np; q++) {
      const k = fwd ? q : np - 1 - q, l = lam[k];
      if (l === 0) continue;
      const i = pa[k], j = pb[k], wi = 1 / m[i], wj = 1 / m[j], W = wi + wj;
      let ux = x[j] - x[i], uy = y[j] - y[i];
      const d = Math.sqrt(ux * ux + uy * uy) + 1e-9; ux /= d; uy /= d;
      const fr = d / (r[i] + r[j]), ri = r[i] * fr, rj = r[j] * fr;   // bracci di leva coerenti con la distanza reale
      const rx = vx[j] - vx[i], ry = vy[j] - vy[i];
      const vn = rx * ux + ry * uy, slip = -rx * uy + ry * ux - (w[i] * ri + w[j] * rj);
      const jn = -vn * 0.22 / W;            // smorzamento normale
      let jt = -slip / (3 * W); const mx = 0.55 * l * ih; if (jt > mx) jt = mx; else if (jt < -mx) jt = -mx;
      const ix = ux * jn - uy * jt, iy = uy * jn + ux * jt;
      vx[i] -= ix * wi; vy[i] -= iy * wi; vx[j] += ix * wj; vy[j] += iy * wj;
      w[i] -= 2 * jt * wi * ri / (r[i] * r[i]); w[j] -= 2 * jt * wj * rj / (r[j] * r[j]);
      const dq = (heat[j] - heat[i]) * cond;
      heat[i] += dq; heat[j] -= dq;
      if (mat[i] !== mat[j]) {
        if (mat[i] === DUST) mat[i] = ROCK; else if (mat[j] === DUST) mat[j] = ROCK;
        if (mat[i] !== STAR && mat[j] !== STAR) continue;
        // la stella digerisce ciò che ingloba
        const a = mat[i] === STAR ? i : j, b = a === i ? j : i;
        if (heat[b] > 0.9 && this.random() < 0.004) { mat[b] = STAR; this.cr[b] = this.cr[a]; this.cg[b] = this.cg[a]; this.cb[b] = this.cb[a]; }
      }
    }
  }

  // -------------------------------------------------------------------- passo

  step(dt = DT) {
    const { x, y, px, py, vx, vy, r, heat, base, mat, nc, lit, dead, holes } = this;
    let n = this.n;
    this.sparks = 0;
    for (let i = 0; i < n; i++) { px[i] = x[i]; py[i] = y[i]; }
    for (const h of holes) { h.px = h.x; h.py = h.y; }

    for (const p of [...this.plan]) if ((p.in -= dt) <= 0) { this.plan.splice(this.plan.indexOf(p), 1); p.run(this); }
    n = this.n;
    if (this.shocks.length) this._shocks(dt);
    // valutata a metà dei sottopassi: congelarla a inizio passo darebbe una coppia spuria ai corpi rotanti
    this.gravity(dt * (SUB - 1) / (2 * SUB));
    this.findPairs(dt);
    const h = dt / SUB;
    for (let s = 0; s < SUB; s++) this._contacts(h, s);

    if (holes.length > 1) this._radiate(dt);
    for (const o of holes) { o.vx += o.ax * dt; o.vy += o.ay * dt; o.x += o.vx * dt; o.y += o.vy * dt; }

    let killed = 0, gas = 0;
    for (let i = 0; i < n; i++) {
      if (mat[i] === GAS) { gas++; base[i] -= dt / (2 * r[i]) * (1 + 0.12 * Math.sqrt(lit[i])); if (base[i] <= 0) { dead[i] = 1; killed++; continue; } }
      const buried = nc[i] >= 5, q = heat[i];
      let target = 0, rate;
      if (mat[i] === STAR) { target = buried ? 1.05 : nc[i] > 1 ? 0.95 : 0.3; rate = nc[i] > 1 ? 0.7 : 0.16; }
      else if (mat[i] === DUST) { target = base[i]; rate = 0.16 + 0.35 * q; }   // la polvere di stelle resta accesa
      else if (buried) { target = base[i]; rate = q > target ? 0.12 + 0.3 * q * q : 0.25; }
      else rate = 0.16 + 0.35 * q;
      if (lit[i] > 0 && mat[i] !== ICE && mat[i] !== GAS) {   // il ghiaccio resta freddo: il calore se ne va con il vapore
        const warm = WARM * Math.sqrt(lit[i]);
        if (warm > target) { target = warm; if (q < warm) rate = 1; }
      }
      heat[i] = q + (target - q) * rate * dt;
      const v2 = vx[i] * vx[i] + vy[i] * vy[i];
      if (v2 > V_MAX * V_MAX) { const k = V_MAX / Math.sqrt(v2); vx[i] *= k; vy[i] *= k; }
      if (!(Math.abs(x[i]) < WORLD && Math.abs(y[i]) < WORLD)) { dead[i] = 1; killed++; if (mat[i] !== GAS) this.lost++; }
    }
    if (holes.length) { killed += this._accrete(dt); this._jets(dt); }
    this.gas = gas; this._sublime(dt);

    const slow = this.steps % 6 === 0;
    if (slow) this.cluster(false);
    if (killed) this.compact();
    this.steps++; this.time += dt;
    this.updateBodies();
    if (slow) this._light();
    if (this.steps % 4 === 0) for (const b of this.all()) if (b.hole || b.count > 14) {
      const L = b.trail.length;             // un frammento che eredita il nome ricomincia la scia
      if (L && Math.hypot(b.trail[L - 2] - b.x, b.trail[L - 1] - b.y) > 24 + Math.hypot(b.vx, b.vy) * 0.2) b.trail.length = 0;
      b.trail.push(b.x, b.y); if (b.trail.length > 640) b.trail.splice(0, 2);
    }
  }

  // -------------------------------------------------------------------- luce

  // Quanta luce riceve ogni granello. Per ogni stella, una mappa di profondità angolare: in ciascuna direzione è illuminato
  // solo il primo granello solido. Polvere e vapore ricevono luce ma non fanno ombra.
  _light() {
    const { n, x, y, r, mat, body, lit, lx, ly, depth, gx: ang, gy: dist } = this, K = RAYS / (2 * Math.PI);
    lit.fill(0, 0, n); lx.fill(0, 0, n); ly.fill(0, 0, n);
    const suns = this.bodies.filter(b => b.count >= 60 && b.star > b.count * 0.4).sort((a, b) => b.m - a.m).slice(0, SUNS);
    for (const s of suns) {
      const own = this.bodies.indexOf(s), R2 = s.R * s.R;
      depth.fill(Infinity);
      for (let i = 0; i < n; i++) {
        const dx = x[i] - s.x, dy = y[i] - s.y, d = dist[i] = Math.sqrt(dx * dx + dy * dy) + 1e-6, a = ang[i] = (Math.atan2(dy, dx) + Math.PI) * K;
        if (mat[i] === DUST || mat[i] === GAS || body[i] === own) continue;
        const h = Math.min(RAYS / 4, r[i] / d * K);
        for (let k = Math.floor(a - h), e = Math.floor(a + h); k <= e; k++) { const c = (k + RAYS) % RAYS; if (d < depth[c]) depth[c] = d; }
      }
      for (let i = 0; i < n; i++) {
        if (mat[i] === STAR) continue;
        const d = dist[i], h = Math.min(RAYS / 4, r[i] / d * K), a = Math.floor(ang[i] - h), e = Math.floor(ang[i] + h);
        let seen = 0;
        for (let k = a; k <= e; k++) if (d <= depth[(k + RAYS) % RAYS] + r[i] * 0.5) seen++;
        if (!seen) continue;
        const f = s.m / Math.max(d * d, R2) * seen / (e - a + 1);
        lit[i] += f; lx[i] += (x[i] - s.x) / d * f; ly[i] += (y[i] - s.y) / d * f;
      }
    }
  }

  // Il vapore è così rado che lo muovono solo la luce e i buchi neri: con la gravità dei corpi ricadrebbe sulla cometa.
  // La spinta segue la radice del flusso, così la coda è visibile da lontano e non smisurata da vicino
  _blow() {
    const { n, mat, ax, ay, lx, ly } = this;
    for (let i = 0; i < n; i++) if (mat[i] === GAS) {
      const k = PUSH / Math.sqrt(Math.sqrt(lx[i] * lx[i] + ly[i] * ly[i]) + 1e-6); ax[i] = lx[i] * k; ay[i] = ly[i] * k;
    }
  }

  // il ghiaccio illuminato si consuma a sbuffi: massa e quantità di moto passano al vapore
  _sublime(dt) {
    const { n, x, y, vx, vy, r, m, mat, dead, body, lit, lx, ly, random } = this;
    for (let i = 0; i < n; i++) {
      if (mat[i] !== ICE || lit[i] <= SNOW || dead[i]) continue;
      if (this.gas >= GAS_MAX || this.n > this.max - GAS_MAX) return;
      if (random() > Math.min(5, 0.25 * (lit[i] - SNOW)) * dt) continue;
      const f = Math.sqrt(lx[i] * lx[i] + ly[i] * ly[i]) + 1e-6, a = (random() - .5) * 2.4, c = Math.cos(a), s = Math.sin(a), v = 8 + 16 * random();
      const ux = -(lx[i] * c - ly[i] * s) / f, uy = -(lx[i] * s + ly[i] * c) / f, dm = m[i] * PUFF, j = .7 + .5 * random();
      const g = this.addGrain(x[i] + ux * r[i], y[i] + uy * r[i], vx[i] + ux * v, vy[i] + uy * v, 2 + 1.6 * random(), dm, [.30 * j, .66 * j, j], 0, 1, GAS);
      this.lit[g] = lit[i]; this.lx[g] = lx[i]; this.ly[g] = ly[i]; this.gas++;
      m[i] -= dm; r[i] *= Math.sqrt(1 - PUFF); vx[i] -= ux * v * PUFF / (1 - PUFF); vy[i] -= uy * v * PUFF / (1 - PUFF);
      if (r[i] < 1.4) { mat[i] = GAS; this.base[i] = 1; this.heat[i] = 0; body[i] = -1; this.gas++; }   // consumato: svanisce anche il resto
    }
  }

  // due buchi neri in orbita si avvicinano sempre più in fretta, irradiando onde (da/dt = -K/a³, come nella formula di Peters)
  _radiate(dt) {
    const { holes } = this;
    for (let i = 0; i < holes.length; i++) for (let j = i + 1; j < holes.length; j++) {
      const A = holes[i], B = holes[j], M = A.m + B.m, d2 = (A.x - B.x) ** 2 + (A.y - B.y) ** 2 + 100;
      const k = Math.min(.1, GW * A.m * B.m * M / (2 * d2 * d2) * dt), ux = (B.vx - A.vx) * k, uy = (B.vy - A.vy) * k;
      A.vx += ux * B.m / M; A.vy += uy * B.m / M; B.vx -= ux * A.m / M; B.vy -= uy * A.m / M;
    }
  }

  _accrete(dt) {
    const { n, x, y, vx, vy, m, heat, dead, holes } = this;
    let killed = 0;
    for (const h of holes) {
      const R = h.R, far = R * 4.5;
      let M = h.m, ux = h.vx * M, uy = h.vy * M, cx = h.x * M, cy = h.y * M, eaten = 0;
      for (let i = 0; i < n; i++) {
        if (dead[i]) continue;
        const dx = x[i] - h.x, dy = y[i] - h.y, d2 = dx * dx + dy * dy;
        if (d2 > far * far) continue;
        const d = Math.sqrt(d2);
        if (d < R * 1.02) {
          M += m[i]; ux += vx[i] * m[i]; uy += vy[i] * m[i]; cx += x[i] * m[i]; cy += y[i] * m[i];
          dead[i] = 1; killed++; eaten++;
          continue;
        }
        // disco di accrescimento: attrito viscoso e riscaldamento verso l'orizzonte
        const t = 1 - d / far, k = 0.35 * t * t * dt;
        vx[i] -= (vx[i] - h.vx) * k; vy[i] -= (vy[i] - h.vy) * k;
        heat[i] += (1.35 * t - heat[i]) * Math.min(1, 1.4 * t * dt);
      }
      if (eaten) {
        h.feed += M - h.m;
        h.x = cx / M; h.y = cy / M; h.vx = ux / M; h.vy = uy / M; h.m = M; h.R = holeRadius(M);
        this.events.push({ type: 'accrete', x: h.x, y: h.y, R: h.R, n: eaten });
      }
    }
    for (let a = 0; a < holes.length; a++) for (let b = holes.length - 1; b > a; b--) {
      const A = holes[a], B = holes[b];
      if (Math.hypot(A.x - B.x, A.y - B.y) > (A.R + B.R) * 0.8) continue;
      const [K, D] = A.m >= B.m ? [A, B] : [B, A], M = K.m + D.m;
      for (const f of ['x', 'y', 'vx', 'vy']) K[f] = (K[f] * K.m + D[f] * D.m) / M;
      const lostMass = 0.05 * D.m;          // irradiata in onde gravitazionali
      K.feed += D.feed; K.m = M - lostMass; K.R = holeRadius(K.m); D.alive = false;
      holes.splice(holes.indexOf(D), 1);
      this.events.push({ type: 'merge', x: K.x, y: K.y, R: K.R });
      a = -1; break;
    }
    return killed;
  }

  // Il plasma impiega JET_N passi a percorrere il getto: a distanza d si trova ciò che il buco nero ha emesso d / velocità fa,
  // con la potenza e la direzione di allora. Così il getto si allunga, si stacca quando il pasto finisce e si piega se l'asse oscilla.
  // Riparano solo i corpi abbastanza grandi: la loro faccia esposta prende tutta la spinta e ciò che sta dietro è in ombra. Frammenti, granelli sciolti e polvere
  // sono investiti ma non fanno ombra.
  _jets(dt) {
    const { n, x, y, vx, vy, r, heat, mat, body, bodies, dead, wall, jc, js } = this;
    for (const h of this.holes) {
      h.feed *= Math.exp(-dt / MEAL);
      const want = clamp(Math.log(h.feed / MEAL / JET_LO + 1e-9) / Math.log(JET_HI / JET_LO), 0, 1), L = jetLength(h.R);
      let j = h.jet;
      if (!j) {
        if (want < 0.2) continue;
        const a = this._axis(h);
        j = h.jet = { on: false, axis: a, age: 0, now: 0, k: 0, P: new Float32Array(JET_N), A: new Float32Array(JET_N).fill(a), wall: new Float32Array(2 * JET_BINS).fill(L) };
      }
      if (!j.on && want >= 0.2) { j.on = true; if (j.now < 0.1) this.events.push({ type: 'jet', x: h.x, y: h.y, vx: h.vx, vy: h.vy, R: h.R, axis: j.axis, power: want }); }
      else if (want <= 0) j.on = false;       // due soglie diverse: con pochi granelli alla volta non sfarfalla
      const aim = j.on ? Math.max(0.25, want) : 0;
      j.now += (aim - j.now) * Math.min(1, dt * (aim > j.now ? 6 : 1.5)); if (!j.on && j.now < 0.01) j.now = 0;
      j.age += dt; j.k = (j.k + 1) % JET_N; j.P[j.k] = j.now;
      j.A[j.k] = j.axis + 0.13 * Math.sin(j.age * 0.9) + 0.05 * Math.sin(j.age * 2.3);
      if (!j.now && !j.P.some(p => p > 0)) { h.jet = null; continue; }

      for (let i = 0; i < JET_N; i++) { jc[i] = Math.cos(j.A[i]); js[i] = Math.sin(j.A[i]); }
      const speed = L / (JET_N * dt), near = 1.5 * h.R; wall.fill(L);
      for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) {
        if (dead[i] || (!pass && (body[i] < 0 || bodies[body[i]].count < JET_SHADE))) continue;
        const dx = x[i] - h.x, dy = y[i] - h.y, d2 = dx * dx + dy * dy;
        if (d2 >= L * L || d2 < near * near) continue;
        const d = Math.sqrt(d2), k = (j.k - ((d / L * JET_N) | 0) + JET_N) % JET_N, p = j.P[k];
        if (p < 0.01) continue;
        const along = dx * jc[k] + dy * js[k], side = along > 0 ? 0 : JET_BINS, W = jetWidth(h.R, d), q = (dy * jc[k] - dx * js[k]) * (side ? -1 : 1) / W, half = r[i] / W;
        if (Math.abs(along) < d * 0.5 || Math.abs(q) > 1 + half) continue;
        const b0 = Math.max(0, ((q - half) * .5 + .5) * JET_BINS | 0), b1 = Math.min(JET_BINS - 1, ((q + half) * .5 + .5) * JET_BINS | 0);
        if (!pass) { if (d > 3 * h.R) for (let b = b0; b <= b1; b++) if (d < wall[side + b]) wall[side + b] = d; continue; }
        let open = false; for (let b = b0; b <= b1; b++) if (d <= wall[side + b] + r[i] * 1.5) open = true;
        if (!open || Math.abs(q) >= 1) continue;
        // vicino all'orizzonte la spinta è debole: il disco di accrescimento continua ad alimentarsi
        const u = clamp((d / h.R - 1.5) / 3.5, 0, 1), f = p * (1 - q * q), ux = dx / d, uy = dy / d;
        const left = clamp(1 - ((vx[i] - h.vx) * ux + (vy[i] - h.vy) * uy) / speed, 0, 1);
        const dv = JET_PUSH * f * u * u * jetWidth(h.R, 0) / W * Math.sqrt(1 - d / L) * left * dt * (mat[i] === DUST || mat[i] === GAS ? 2 : 1);
        vx[i] += ux * dv; vy[i] += uy * dv;
        if (mat[i] !== GAS && heat[i] < 1.4 * f) heat[i] += (1.4 * f - heat[i]) * Math.min(1, 3 * f * dt);
      }
      for (let b = 0; b < 2 * JET_BINS; b++) j.wall[b] += (wall[b] - j.wall[b]) * 0.3;   // solo per il disegno, senza scatti
    }
  }
  // asse perpendicolare alla direzione da cui arriva la materia: il getto non soffia via il proprio pasto
  _axis(h) {
    let X = 0, Y = 0;
    for (let i = 0; i < this.n; i++) {
      const dx = this.x[i] - h.x, dy = this.y[i] - h.y, d2 = dx * dx + dy * dy;
      if (d2 > (4 * h.R) ** 2 && d2 < (24 * h.R) ** 2) { const k = this.m[i] / d2; X += dx * k; Y += dy * k; }
    }
    return X || Y ? Math.atan2(Y, X) + Math.PI / 2 : this.random() * Math.PI * 2;
  }

  _shocks(dt) {
    const { n, x, y, vx, vy, heat, shocks, random } = this;
    for (let s = shocks.length - 1; s >= 0; s--) {
      const k = shocks[s], r0 = k.r, r1 = k.r + k.speed * dt;
      for (let i = 0; i < n; i++) {
        const dx = x[i] - k.x, dy = y[i] - k.y, d2 = dx * dx + dy * dy;
        if (d2 < r0 * r0 || d2 >= r1 * r1) continue;
        const d = Math.sqrt(d2) + 1e-6, q = d / k.R, f = k.v / (1 + q * q * 0.8) * (0.7 + 0.6 * random());
        const a = (random() - 0.5) * 0.5, c = Math.cos(a), sn = Math.sin(a), ux = dx / d, uy = dy / d;
        vx[i] += (ux * c - uy * sn) * f; vy[i] += (ux * sn + uy * c) * f;
        heat[i] = Math.min(1.9, heat[i] + k.heat * Math.exp(-q * 1.5) * (0.12 + 1.35 * random() ** 2.5));
      }
      k.r = r1;
      if (k.r > k.max) shocks.splice(s, 1);
    }
  }

  compact() {
    const { dead } = this;
    const arr = [this.x, this.y, this.px, this.py, this.ox, this.oy, this.vx, this.vy, this.ax, this.ay, this.w, this.r, this.m,
      this.heat, this.base, this.cr, this.cg, this.cb, this.mat, this.nc, this.body, this.lit, this.lx, this.ly];
    let n = this.n;
    for (let i = 0; i < n; i++) {
      if (!dead[i]) continue;
      while (n > i + 1 && dead[n - 1]) dead[--n] = 0;
      n--; dead[i] = 0;
      if (n > i) for (const a of arr) a[i] = a[n];
    }
    this.n = n; this.np = 0;
  }

  // -------------------------------------------------------------------- corpi

  *all() { yield* this.bodies; yield* this.holes; }

  cluster(fresh = true) {
    if (fresh) this.findPairs(0);
    const { n, np, pa, pb, x, y, r, parent, cnt, slot, body, dead } = this;
    for (let i = 0; i < n; i++) { parent[i] = i; cnt[i] = 0; slot[i] = -1; }
    const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    for (let k = 0; k < np; k++) {
      const i = pa[k], j = pb[k];
      if (dead[i] || dead[j]) continue;
      const dx = x[i] - x[j], dy = y[i] - y[j], s = (r[i] + r[j]) * 1.1;
      if (dx * dx + dy * dy < s * s) { const a = find(i), b = find(j); if (a !== b) parent[a] = b; }
    }
    for (let i = 0; i < n; i++) if (!dead[i]) cnt[find(i)]++;
    const roots = [];
    for (let i = 0; i < n; i++) if (cnt[i] >= 5) { slot[i] = roots.length; roots.push(i); }
    // ogni vecchio corpo cede la propria identità al frammento che ne contiene di più
    const votes = new Map(), old = this.bodies, OB = old.length + 1;
    for (let i = 0; i < n; i++) {
      const s = slot[find(i)];
      if (s >= 0 && body[i] >= 0) { const key = s * OB + body[i]; votes.set(key, (votes.get(key) || 0) + 1); }
    }
    const list = [...votes].sort((a, b) => b[1] - a[1]), out = new Array(roots.length).fill(null), used = new Set();
    for (const [key] of list) {
      const s = (key / OB) | 0, o = key % OB;
      if (out[s] || used.has(o)) continue;
      out[s] = old[o]; used.add(o);
    }
    for (let o = 0; o < old.length; o++) if (!used.has(o)) {
      const a = old[o]; a.alive = false;
      // assorbito da un altro corpo: è uno scontro, v è la velocità con cui si sono incontrati.
      // I pezzi appena staccati che si riattaccano non contano: dopo un urto succede di continuo
      if (this.time - a.born < 1 && a.born > 0) continue;
      const hit = list.find(([key]) => key % OB === o), b = hit && out[(hit[0] / OB) | 0];
      if (b) this.events.push({ type: 'impact', x: a.x, y: a.y, R: a.R, m: a.m, v: Math.hypot(a.vx - b.vx, a.vy - b.vy) });
    }
    for (let s = 0; s < out.length; s++) if (!out[s]) out[s] = this.newBody();
    this.bodies = out;
    for (let i = 0; i < n; i++) body[i] = dead[i] ? -1 : slot[find(i)];
  }

  updateBodies() {
    const { n, bodies, body, x, y, vx, vy, m, heat, mat } = this;
    for (const b of bodies) { b.m = b.count = b.heat = b.star = b.ice = b.R = b.spin = 0; b.sx = b.sy = b.su = b.sv = 0; }
    for (let i = 0; i < n; i++) {
      const s = body[i]; if (s < 0) continue;
      const b = bodies[s], q = m[i];
      b.m += q; b.sx += q * x[i]; b.sy += q * y[i]; b.su += q * vx[i]; b.sv += q * vy[i];
      b.heat += heat[i]; b.count++; if (mat[i] === STAR) b.star++; else if (mat[i] === ICE) b.ice++;
    }
    let gone = false;
    for (const b of bodies) {
      if (!b.count) { gone = true; continue; }
      b.x = b.sx / b.m; b.y = b.sy / b.m; b.vx = b.su / b.m; b.vy = b.sv / b.m; b.heat /= b.count;
    }
    for (let i = 0; i < n; i++) {
      const s = body[i]; if (s < 0) continue;
      const b = bodies[s], dx = x[i] - b.x, dy = y[i] - b.y;
      b.R += m[i] * (dx * dx + dy * dy);
      b.spin += m[i] * (dx * (vy[i] - b.vy) - dy * (vx[i] - b.vx));
    }
    for (const b of bodies) if (b.count) { b.spin /= b.R + 1e-9; b.R = Math.sqrt(2 * b.R / b.m) + 2; }
    if (gone) {
      const keep = [], map = bodies.map(b => { if (b.count) return keep.push(b) - 1; b.alive = false; return -1; });
      for (let i = 0; i < n; i++) if (body[i] >= 0) body[i] = map[body[i]];
      this.bodies = keep;
    }
  }

  // ------------------------------------------------------- azioni del giocatore

  pick(x, y, slack = 0) {
    let best = null, bd = Infinity;
    for (const h of this.holes) { const d = Math.hypot(h.x - x, h.y - y); if (d < h.R * 1.5 + slack && d < bd) { bd = d; best = h; } }
    if (best) return best;
    for (let i = 0; i < this.n; i++) {
      const s = this.body[i]; if (s < 0) continue;
      const d = Math.hypot(this.x[i] - x, this.y[i] - y) - this.r[i];
      if (d < bd && d < slack + 3) { bd = d; best = this.bodies[s]; }
    }
    return best;
  }

  _each(b, fn) { const s = this.bodies.indexOf(b); if (s >= 0) for (let i = 0; i < this.n; i++) if (this.body[i] === s) fn(i); }

  setVelocity(b, vx, vy) {
    if (b.hole) { b.vx = vx; b.vy = vy; return; }
    const dx = vx - b.vx, dy = vy - b.vy;
    this._each(b, i => { this.vx[i] += dx; this.vy[i] += dy; });
    b.vx = vx; b.vy = vy;
  }

  translate(b, dx, dy) {
    const lim = WORLD - b.R - 20;
    dx = clamp(b.x + dx, -lim, lim) - b.x; dy = clamp(b.y + dy, -lim, lim) - b.y;
    b.x += dx; b.y += dy;
    if (b.hole) { b.px += dx; b.py += dy; return; }
    this._each(b, i => { this.x[i] += dx; this.px[i] += dx; this.y[i] += dy; this.py[i] += dy; });
  }

  setMass(b, M) {
    if (b.hole) { b.m = M; b.R = holeRadius(M); return; }
    const k = M / b.m;
    this._each(b, i => { this.m[i] *= k; });
    b.m = M;
  }

  remove(b) {
    b.alive = false;
    if (b.hole) { this.holes.splice(this.holes.indexOf(b), 1); return; }
    this._each(b, i => { this.dead[i] = 1; });
    this.compact(); this.updateBodies();
  }

  escapeVelocity(b) { return Math.sqrt(2 * b.m / b.R); }

  explode(b, x, y, power) {
    const R = Math.max(b.R, 8);
    const v = b.hole ? 260 * power : Math.max(26, this.escapeVelocity(b)) * 1.55 * power;
    this.shocks.push({ x, y, r: 0, R, v, heat: 0.9 * Math.sqrt(power), speed: 620, max: R * 2 + 260 * power });
    this.events.push({ type: 'explosion', x, y, vx: b.vx, vy: b.vy, R, power, v });
  }

  // taglia i corpi attraversati dal segmento e ne spinge via le metà
  slice(x0, y0, x1, y1, force) {
    const L = Math.hypot(x1 - x0, y1 - y0); if (L < 4) return 0;
    const ux = (x1 - x0) / L, uy = (y1 - y0) / L, hit = new Set();
    const { n, body, m, heat } = this;
    const kerf = 3.4;
    for (let i = 0; i < n; i++) {
      const dx = this.x[i] - x0, dy = this.y[i] - y0, t = dx * ux + dy * uy, s = -dx * uy + dy * ux;
      if (body[i] >= 0 && t > -3 && t < L + 3 && Math.abs(s) < kerf) hit.add(body[i]);
    }
    for (const s of hit) {
      const b = this.bodies[s];
      let mp = 0, mm = 0;
      for (let i = 0; i < n; i++) if (body[i] === s) { if (-(this.x[i] - x0) * uy + (this.y[i] - y0) * ux > 0) mp += m[i]; else mm += m[i]; }
      if (!mp || !mm) continue;
      const v = Math.max(14, this.escapeVelocity(b)) * 1.15 * force;
      const vp = v * mm / (mp + mm), vm = v * mp / (mp + mm);
      for (let i = 0; i < n; i++) if (body[i] === s) {
        const side = -(this.x[i] - x0) * uy + (this.y[i] - y0) * ux, a = side > 0 ? vp : -vm;
        this.vx[i] += -uy * a; this.vy[i] += ux * a;
        const near = Math.exp(-Math.abs(side) / 5);
        heat[i] = Math.min(1.8, heat[i] + 1.5 * near);
        const push = side > 0 ? 1.6 : -1.6;  // fessura iniziale
        this.x[i] += -uy * push; this.y[i] += ux * push;
      }
      const c = (b.x - x0) * ux + (b.y - y0) * uy, half = Math.min(b.R, L);
      this.events.push({ type: 'slice', x0: x0 + ux * (c - half), y0: y0 + uy * (c - half), x1: x0 + ux * (c + half), y1: y0 + uy * (c + half), vx: b.vx, vy: b.vy, R: b.R });
    }
    if (hit.size) { this.cluster(); this.updateBodies(); }
    return hit.size;
  }

  // fotografia dello stato, per annullare un'azione
  save() {
    const n = this.n, a = {};
    for (const k of STATE) a[k] = this[k].slice(0, n);
    const copy = b => ({ ...b, trail: b.trail.slice(), ...(b.jet && { jet: { ...b.jet, P: b.jet.P.slice(), A: b.jet.A.slice(), wall: b.jet.wall.slice() } }) });
    return { n, a, bodies: this.bodies.map(copy), holes: this.holes.map(copy), shocks: this.shocks.map(q => ({ ...q })), plan: this.plan.map(q => ({ ...q })), time: this.time };
  }
  restore(s) {
    for (const b of this.all()) b.alive = false;
    this.n = s.n; this.np = 0; this.dead.fill(0);
    for (const k of STATE) this[k].set(s.a[k]);
    this.gas = 0; for (let i = 0; i < s.n; i++) if (this.mat[i] === GAS) this.gas++;
    this.bodies = s.bodies; this.holes = s.holes; this.shocks = s.shocks; this.plan = s.plan; this.events.length = 0;
  }

  // corpo che domina gravitazionalmente un punto, fra quelli in `from`
  dominant(x, y, except, from = this.all()) {
    let best = null, bg = 0;
    for (const b of from) {
      if (b === except) continue;
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < b.R * 0.9) continue;
      const g = b.m / (d * d);
      if (g > bg) { bg = g; best = b; }
    }
    return best;
  }

  // Forze di gravità sul corpo b: `parts` ha un vettore per ogni altro corpo e uno (body: null) per l'insieme dei
  // granelli sciolti; fx e fy sono la risultante. Fra corpi distinti non c'è altro: chi si tocca è un corpo solo.
  // Granelli e pezzi piccoli a ridosso di b contano come parte di b: rimbalzano, e farebbero tremare i vettori.
  forces(b) {
    const { n, body, x, y, m } = this, parts = [], skin = b.hole ? 0 : b.R * 1.3 + 8, Q = b.hole ? -1.5 * HOLE_SOFT : 0.375, R2 = b.R * b.R;
    let fx = 0, fy = 0, lx = 0, ly = 0;
    // massa puntiforme più il primo termine dovuto all'estensione dei due corpi, simmetrico: azione = reazione
    const pull = (dx, dy, M, q, min2) => { const d2 = Math.max(dx * dx + dy * dy, min2); return b.m * M / (d2 * Math.sqrt(d2)) * (1 + (Q * R2 + q) / d2); };
    for (const o of this.all()) {
      if (o === b) continue;
      const dx = o.x - b.x, dy = o.y - b.y, o2 = o.R * o.R;
      if (!o.hole && !b.hole && Math.min(o.count, b.count) <= 120 && dx * dx + dy * dy < (1.2 * (b.R + o.R) + 8) ** 2) continue;
      const k = pull(dx, dy, o.m, (o.hole ? -1.5 * HOLE_SOFT : 0.375) * o2, Math.max(R2, o2));
      parts.push({ body: o, fx: dx * k, fy: dy * k }); fx += dx * k; fy += dy * k;
    }
    for (let i = 0; i < n; i++) if (body[i] < 0) {
      const dx = x[i] - b.x, dy = y[i] - b.y;
      if (dx * dx + dy * dy < skin * skin) continue;
      const k = pull(dx, dy, m[i], 0, R2);
      lx += dx * k; ly += dy * k;
    }
    if (lx || ly) parts.push({ body: null, fx: lx, fy: ly });
    return { parts, fx: fx + lx, fy: fy + ly };
  }

  circular(x, y, except, m = 0, dir = 1, from) {
    const c = this.dominant(x, y, except, from);
    if (!c) return null;
    const dx = x - c.x, dy = y - c.y, d = Math.hypot(dx, dy), v = orbitSpeed(c, d, m) * dir;
    return { vx: c.vx - dy / d * v, vy: c.vy + dx / d * v, center: c };
  }

  // traiettoria prevista trattando i corpi come punti
  predict(target, probe, steps = 420, dt = 1 / 24) {
    const P = [];
    for (const b of this.all()) if (b.hole || b.count > 40 || b === target) P.push({ x: b.x, y: b.y, vx: b.vx, vy: b.vy, m: b.m, R: b.R, me: b === target });
    P.sort((a, b) => b.m - a.m);
    if (P.length > 14) { const keep = P.slice(0, 14), t = P.find(p => p.me); if (t && !keep.includes(t)) keep.push(t); P.length = 0; P.push(...keep); }
    if (probe) P.push({ ...probe, me: true });
    const me = P.find(p => p.me), out = [];
    if (!me) return { path: out, hit: false };
    for (let s = 0; s < steps; s++) {
      for (const a of P) {
        let gx = 0, gy = 0;
        for (const b of P) if (a !== b) {
          const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy + 60, k = b.m / (d2 * Math.sqrt(d2));
          gx += dx * k; gy += dy * k;
        }
        a.gx = gx; a.gy = gy;
      }
      for (const a of P) { a.vx += a.gx * dt; a.vy += a.gy * dt; a.x += a.vx * dt; a.y += a.vy * dt; }
      out.push(me.x, me.y);
      for (const b of P) if (b !== me && Math.hypot(b.x - me.x, b.y - me.y) < b.R + me.R * 0.8) return { path: out, hit: true };
      if (Math.abs(me.x) > WORLD || Math.abs(me.y) > WORLD) break;
    }
    return { path: out, hit: false };
  }
}

// velocità circolare attorno a un disco: da vicino attira più di una massa puntiforme (sviluppo in R/r)
export function orbitSpeed(c, r, m = 0) {
  const q = c.hole ? 0 : Math.min(0.95, (c.R || 0) / r) ** 2;
  return Math.sqrt((c.m * (1 + q * (0.375 + q * (0.234 + q * 0.171))) + m) / r);
}
export function holeRadius(m) { return 25 * Math.sqrt(m / 1e7); }
export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
