// Polvere e granelli messi a mano: il pennello dello strumento Spruzza e gli anelli dell'ispettore.
import { ROCK, DUST, ICE, GAS, WORLD } from './physics.js';
import { hex, mix, disc } from './scenes.js';

// r: raggio minimo e massimo; k: massa per raggio², come nelle fasce, nella ghiaia di Genesi e nelle comete; sw: i due colori estremi
export const SPRAY = {
  polvere: { label: 'Polvere', mat: DUST, r: [1.5, 3], k: 1.5, base: 0, sw: ['#e8d6bc', '#a8907c'] },
  roccia: { label: 'Roccia', mat: ROCK, r: [2.2, 3], k: 110, base: .3, sw: ['#d9905e', '#a88468'] },
  ghiaccio: { label: 'Ghiaccio', mat: ICE, r: [2.2, 3], k: 120, base: 0, sw: ['#eefaff', '#9fd0e2'] },
};
const EDGE = WORLD - 150;             // lo stesso margine dello strumento Crea
const CELL = 12;                      // più della distanza fra i centri di due granelli a contatto

// Chi occupa un rettangolo. free(x, y, r, dust) dice se un granello nuovo ci sta senza toccare nulla di ciò che urterebbe:
// un contatto già sovrapposto alla nascita lo farebbe schizzare via. Polvere con polvere e vapore non si urtano.
function room(sim, x0, y0, x1, y1) {
  const cells = new Map(), id = (x, y) => Math.floor(x / CELL) * 4096 + Math.floor(y / CELL);
  const add = i => { const c = id(sim.x[i], sim.y[i]), q = cells.get(c); if (q) q.push(i); else cells.set(c, [i]); };
  for (let i = 0; i < sim.n; i++) if (sim.mat[i] !== GAS && sim.x[i] > x0 - CELL && sim.x[i] < x1 + CELL && sim.y[i] > y0 - CELL && sim.y[i] < y1 + CELL) add(i);
  const free = (x, y, r, dust) => {
    for (const h of sim.holes) if (Math.hypot(h.x - x, h.y - y) < h.R * 1.02 + r) return false;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of cells.get(id(x + a * CELL, y + b * CELL)) || []) {
      if (!(dust && sim.mat[i] === DUST) && Math.hypot(sim.x[i] - x, sim.y[i] - y) < (sim.r[i] + r) * 1.02) return false;
    }
    return true;
  };
  return { add, free };
}

// Un tratto di pennello: una macchia dove comincia (dab), poi una scia (line). `cover` è la frazione di area coperta dai granelli.
// Alla fine `full` dice se si è raggiunto il limite di granelli, `edge` se qualcuno sarebbe caduto oltre il bordo.
// `before` è chiamata una volta sola, prima del primo granello: lì si salva lo stato da annullare.
export class Stroke {
  constructor(sim, { key = 'polvere', R = 30, cover = .15, orbit = true, before } = {}) {
    const [a, b] = SPRAY[key].r;
    Object.assign(this, { sim, T: SPRAY[key], R, orbit, before, count: 0, carry: 0, full: false, edge: false });
    this.per = cover / (Math.PI * (a * a + a * b + b * b) / 3);   // granelli per unità di area
    this.col = this.T.sw.map(hex);
    this.from = [...sim.all()];         // si orbita attorno a chi c'era già, non ai mucchi appena spruzzati
  }

  _room(x0, y0, x1, y1) { this.from = this.from.filter(b => b.alive); return room(this.sim, x0 - this.R, y0 - this.R, x1 + this.R, y1 + this.R); }

  dab(x, y) {
    const { sim, R } = this, q = this._room(x, y, x, y);
    for (let k = Math.round(this.per * Math.PI * R * R); k > 0 && !this.full; k--) this._drop(q, () => { const d = R * Math.sqrt(sim.random()), a = sim.random() * 6.2832; return [x + d * Math.cos(a), y + d * Math.sin(a)]; });
  }

  // I granelli nascono sul fronte del cerchio che avanza, cioè solo dove il pennello non era ancora passato: la densità è la
  // stessa ovunque e non dipende da quanti segmenti compongono il tratto
  line(x0, y0, x1, y1) {
    const { sim, R } = this, L = Math.hypot(x1 - x0, y1 - y0), k = this.per * 2 * R; if (!L) return;
    const ux = (x1 - x0) / L, uy = (y1 - y0) / L, q = this._room(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1));
    let s = (1 - this.carry) / k;
    for (; s <= L && !this.full; s += 1 / k) this._drop(q, () => { const u = 2 * sim.random() - 1, f = s + R * Math.sqrt(1 - u * u); return [x0 + ux * f - uy * u * R, y0 + uy * f + ux * u * R]; });
    this.carry = Math.min(1, Math.max(0, 1 - (s - L) * k));
  }

  _drop(q, where) {
    const { sim, T } = this, r = T.r[0] + (T.r[1] - T.r[0]) * sim.random(), m = T.k * r * r;
    for (let t = 0; t < 12; t++) {
      const [x, y] = where();
      if (Math.max(Math.abs(x), Math.abs(y)) > EDGE) { this.edge = true; continue; }
      if (!q.free(x, y, r, T.mat === DUST)) continue;
      if (sim.n >= sim.max) { this.full = true; return; }
      if (!this.count++) this.before?.();
      const v = this.orbit && sim.circular(x, y, null, m, 1, this.from) || { vx: 0, vy: 0 }, j = .65 + .6 * sim.random();
      q.add(sim.addGrain(x, y, v.vx, v.vy, r, m, mix(...this.col, sim.random()).map(c => c * j), 0, T.base, T.mat));
      return;
    }
  }
}

// Anelli: una fascia per volta, dalla più interna, con raggi in unità di b.R e colori presi da «Signore degli anelli».
// Quelli dei buchi neri stanno oltre l'attrito del disco di accrescimento (4.5 R) e brillano come le galassie, perché lì spesso è buio
const BANDS = [[1.4, 1.8, '#8d7a68', '#cbb394'], [1.87, 2.5, '#f2dfbd', '#d9b98c'], [2.6, 3.05, '#c9b7a4', '#9fb0b8']];
const HOLE_BANDS = [[4.8, 6, '#ffd9a0', '#ff9a5a'], [6.2, 8, '#ff9a5a', '#ff6a4a'], [8.3, 10, '#ff6a4a', '#b04a7a']];
const THICK = .0075;                  // granelli per unità di area, attorno a un gigante

// Aggiunge a b la prima fascia libera. `before` è chiamata prima di modificare la simulazione. Restituisce { n } granelli aggiunti,
// più `tide` (il corpo la cui marea disperderà l'anello) se c'è; oppure { no } con il motivo: 'small', 'full', 'limit' o 'edge'
export function rings(sim, b, before) {
  if (!b.hole && b.count <= 70) return { no: 'small' };   // gli asteroidi: gravità debole e forma irregolare
  const size = Math.min(1.3, Math.max(.7, b.R / 90)), bands = b.hole ? HOLE_BANDS : BANDS;
  for (const [f0, f1, inner, outer] of bands) {
    const r0 = f0 * b.R, r1 = f1 * b.R, want = Math.round(Math.min(2200, Math.max(200, THICK * (1.3 / size) ** 2 * Math.PI * (r1 * r1 - r0 * r0))));
    let dust = 0;
    for (let i = 0; i < sim.n; i++) if (sim.mat[i] === DUST) { const d = Math.hypot(sim.x[i] - b.x, sim.y[i] - b.y); if (d > r0 && d < r1) dust++; }
    if (dust > want / 3) continue;      // già occupata, anche da un anello dello scenario
    if (sim.n + want > sim.max) return { no: 'limit' };
    if (Math.max(Math.abs(b.x), Math.abs(b.y)) + r1 > EDGE) return { no: 'edge' };
    const n0 = sim.n, q = room(sim, b.x - r1, b.y - r1, b.x + r1, b.y + r1), D = sim.dominant(b.x, b.y, b);
    before?.();
    disc(sim, b, r0, r1, want, inner, outer, { pow: .9, size, dir: b.spin < 0 ? -1 : 1, glow: b.hole ? .6 : 0, free: (x, y, r) => q.free(x, y, r, true) });
    // oltre 0.4 raggi di Hill l'anello dura poco: misurato nel Sistema, metà si perde in una quindicina di secondi
    return { n: sim.n - n0, tide: D && r1 > .4 * Math.hypot(D.x - b.x, D.y - b.y) * Math.cbrt(b.m / (3 * D.m)) ? D : null };
  }
  return { no: 'full' };
}
