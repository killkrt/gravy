// La partitura della modalità IDM: legge i corpi in scena e a ogni sedicesimo dice che cosa suonare. Nessun suono qui: lo fa idm.js.
//  - il corpo più massiccio è la batteria e il basso; le stelle tengono gli accordi
//  - ogni altro corpo ripete una frase tutta sua, lunga un numero di passi diverso dalle altre: insieme fanno un poliritmo.
//    L'orbita fa ruotare la frase, e ogni sedicesimo di giro suona un accento e ne cambia una nota
//  - l'attrazione che un corpo subisce infittisce la sua frase, e la nota di chi lo attrae ne modula il timbro
//  - il calore sporca, le onde gravitazionali fanno balbettare tutto, esplosioni e fusioni interrompono il ritmo e lo fanno ripartire
import { clamp } from './physics.js';

const TAU = 2 * Math.PI, KEEP = 3, SECTORS = 16;
export const SLOTS = 8;
const LENGTHS = [16, 12, 10, 14, 7, 9, 11, 5];          // passi della frase di ogni voce
const ROOTS = [0, 0, 1, -1, -2, -2, 2, -1];             // gradi del basso: La, Do, Sol, Mi, Re
const LEAPS = [0, 0, 1, 2, 2, 4, 5, 5, 7, -1, -3];      // salti possibili dentro una frase
// probabilità di ogni colpo nella battuta: se ne estrae un disegno, che resta per quattro battute
const KICK = [1, 0, 0, .15, 0, .1, .55, .1, 0, .25, .75, 0, 0, .3, .1, .2], SNARE = [0, 0, 0, .05, 1, 0, .1, .35, 0, .3, 0, .1, .95, 0, .15, .35];
export const euclid = (k, n, i) => ((i * k) % n + n) % n < k;     // k colpi distribuiti il più uniformemente possibile su n passi
const fit = d => { while (d > 27) d -= 5; return d; };            // sopra i 2,5 kHz si scende di un'ottava
export const bpm = flow => 92 * Math.sqrt(flow);                  // il tempo della simulazione, attenuato: da 23 a 184

export class Score {
  constructor(random = Math.random) {
    this.random = random; this.voices = Array(SLOTS).fill(null); this.sun = null; this.step = 0; this.root = 0;
    this.slow = .06; this.wave = 0; this.grit = 0; this.gritPan = 0; this.eaten = 0; this.zapPan = 0; this.drive = 0;
    this.hold = 0; this.loop = null; this.past = []; this._deal();
  }
  _pick(a) { return a[(this.random() * a.length) | 0]; }
  _deal() { const roll = (p, k = 1) => p.map(v => this.random() < v * k ? .75 + .25 * v : 0); this.kick = roll(KICK); this.snare = roll(SNARE); this.hatLen = this._pick([3, 5, 6, 7]); }

  // ------------------------------------------------------------------- ascolto
  // a ogni fotogramma: quanto è nuova l'onda che attraversa la vista (come in ripple.js, a un'onda continua ci si abitua)
  listen(stir, dt) {
    const ref = .1 + .9 * this.slow, aim = stir ** 3 / (stir ** 3 + ref ** 3);
    this.slow += (stir - this.slow) * Math.min(1, dt / 14);
    this.wave += (aim - this.wave) * (1 - Math.exp(-dt / (aim > this.wave ? .05 : .7)));
    this.grit *= Math.exp(-dt * 5);
  }
  spark(s, pan, gain) { this.grit += Math.min(2.5, (s / 200) ** 1.5) * gain; this.gritPan = pan; }
  accrete(n, pan) { this.eaten += n; this.zapPan = pan; }
  // il ritmo tace per `steps` passi, poi rientra con una rullata
  stop(steps) { this.hold = Math.max(this.hold, steps); this.loop = null; }

  _role(b) { return b.hole ? 'hole' : b.star > b.count / 2 ? 'star' : b.ice > b.count / 2 ? 'ice' : b.count > 90 ? 'planet' : 'rock'; }
  _degree(m) {
    let d = clamp(Math.round(14 - 2.6 * Math.log10(m / 1e6)), 7, 19);
    while (this.voices.some(v => v && v.deg === d)) d++;
    return d;
  }

  // prima di ogni passo: chi suona, attorno a chi gira, quanto è attratto e quanto è caldo
  observe({ bodies, holes }, place) {
    const list = [...holes, ...bodies.filter(b => b.count > 14)].filter(b => b.alive).sort((a, b) => b.m - a.m), near = new Set(list.slice(0, SLOTS + KEEP));
    const had = this.voices.some(Boolean); this.sun = list[0] || null;
    this.voices = this.voices.map(v => v && near.has(v.b) ? v : null);
    if (had && !this.voices.some(Boolean)) { this.step = 0; this.loop = null; this.hold = 0; this.past.length = 0; this._deal(); }   // scena nuova, brano nuovo
    for (const b of list.slice(0, SLOTS)) {
      if (this.voices.some(v => v?.b === b)) continue;
      const slot = this.voices.indexOf(null); if (slot < 0) break;
      this.voices[slot] = { b, slot, deg: this._degree(b.m), len: LENGTHS[slot], cell: Array.from({ length: 8 }, () => this._pick(LEAPS)), sector: null, center: null, turn: 0 };
    }
    let motion = 0, mass = 0;
    for (const v of this.voices) {
      if (!v) continue;
      const b = v.b; let by = null, pull = 0;
      for (const o of this.voices) if (o && o !== v) { const g = o.b.m / Math.max(1, (o.b.x - b.x) ** 2 + (o.b.y - b.y) ** 2); if (g > pull) { pull = g; by = o; } }
      v.role = this._role(b); v.by = by; v.pull = clamp(Math.log10(1 + pull) / 2.6, 0, 1);
      v.dirt = clamp(((b.heat || 0) - (v.role === 'star' ? 1 : .4)) / .8, 0, 1);
      // chi domina la scena non orbita: avanza con la propria rotazione, a meno che non abbia un compagno di peso simile
      const orbits = by && (b !== this.sun || by.b.m > .3 * b.m), old = v.turn;
      v.turn = orbits ? Math.atan2(b.y - by.b.y, b.x - by.b.x) : old + (b.spin || .1) * .16;
      const sector = Math.floor(v.turn / TAU * SECTORS), same = v.center === (orbits ? by.b : null);
      v.cross = same && v.sector !== null && v.sector !== sector; v.sector = sector; v.center = orbits ? by.b : null;
      if (v.cross) v.cell[((sector % 8) + 8) % 8] = this._pick(LEAPS);
      const p = place(b.x, b.y); v.pan = p.pan; v.gain = p.gain;
      if (b !== this.sun) { motion += b.m * Math.min(400, Math.hypot(b.vx - this.sun.vx, b.vy - this.sun.vy)); mass += b.m; }
    }
    this.drive += ((mass ? clamp(motion / mass / 220, 0, 1) : 0) - this.drive) * .1;
  }

  // ------------------------------------------------------------------ un passo
  // Colpi: { k: tipo, at: ritardo in passi da 0 a 1, v: forza, ... }
  next() {
    const R = this.random, i = this.step++, s = i % 16, bar = Math.floor(i / 16), L = this.loop;
    let out;
    if (L && L.left > 0) {
      // balbettio: gli ultimi passi si ripetono, sempre più stretti e più acuti, mentre il tempo continua a scorrere sotto
      const j = L.n++, from = L.steps[j % L.steps.length], up = L.climb * Math.floor(j / L.steps.length); L.left--;
      out = from.map(h => ({ ...h, v: h.v * .9, d: h.d === undefined ? h.d : fit(h.d + up), rate: (h.rate || 1) * 1.06 ** up }));
      if (L.steps.length === 1) out = out.flatMap(h => [{ ...h, at: h.at / 2 }, { ...h, at: h.at / 2 + .5, v: h.v * .7 }]);
    } else {
      out = this._play(s, bar, i); this.loop = null;
      this.past.push(out.filter(h => h.k !== 'pad')); if (this.past.length > 4) this.past.shift();
      const n = this._pick([1, 2, 2, 3]);
      if (s % 2 && !this.hold && this.past.length >= n && R() < .5 * (this.wave - .15)) this.loop = { steps: this.past.slice(-n), left: this._pick([3, 4, 6, 8]), n: 0, climb: this._pick([0, 0, 1, -1]) };
    }
    // urti e materia inghiottita: polvere di colpi, tanto più fitta quanto più lo sciame è vivo
    const live = clamp((this.grit - 2) / 9, 0, 1);
    for (let q = 0; q < 4; q++) if (R() < live * .8) out.push({ k: 'tick', at: q / 4, v: .3 + .7 * R() * live, d: 20 + ((R() * 12) | 0), pan: clamp(this.gritPan + R() - .5, -1, 1) });
    if (this.eaten) { out.push({ k: 'zap', at: this._pick([0, .25, .5]), v: Math.min(1, .3 + .1 * Math.sqrt(this.eaten)), d: this._pick([5, 7, 8, 10]) + this.root, pan: this.zapPan }); this.eaten = 0; }
    return out;
  }

  _play(s, bar, i) {
    const R = this.random, out = [], add = h => out.push(h), all = this.voices.filter(Boolean); if (!all.length) return out;
    const sun = all.find(v => v.b === this.sun) || all[0], chief = all.find(v => v !== sun) || sun, section = Math.floor(bar / 8) % 4;
    if (!s) {
      // l'armonia segue l'orbita del secondo corpo per massa
      this.root = ROOTS[(((Math.floor(chief.turn / TAU * 8) + Math.floor(bar / 4)) % 8) + 8) % 8];
      if (bar && bar % 4 === 0) this._deal();
    }
    const root = this.root, busy = Math.max(this.drive, .5 * this.wave), fill = bar % 4 === 3 && s >= 12;

    // accordi: due battute ciascuno, divisi fra le stelle; se non ce ne sono, li tiene chi domina
    if (i % 32 === 0) {
      const who = all.filter(v => v.role === 'star'); if (!who.length) who.push(sun);
      [5, 7, 8, 11].forEach((d, n) => { const v = who[n % who.length]; add({ k: 'pad', at: 0, slot: v.slot, d: root + d, v: v.role === 'star' ? 1 : .6, len: 32, open: v.pull, dark: v.b.hole }); });
    }

    // batteria e basso
    if (this.hold) {
      if (--this.hold < 4) for (let q = 0; q < 4; q++) add({ k: 'snare', at: q / 4, v: .25 + .15 * (4 - this.hold) * (q + 1) / 4, rate: 1 + .12 * (3 - this.hold) + .03 * q });
      if (!this.hold) this.landing = true;
    } else {
      const breath = section === 2 && bar % 8 < 4, k = this.landing ? 1 : breath ? 0 : this.kick[s], heavy = sun.b.hole ? 1 : clamp(Math.log10(sun.b.m / 1e6) / 1.6, 0, .9);
      if (k) add({ k: 'kick', at: 0, v: k, heavy });
      if (this.landing) { add({ k: 'crash', at: 0, v: 1 }); this.landing = false; }
      if (this.kick[s] || (s % 4 === 3 && R() < .3)) add({ k: 'bass', at: 0, v: breath ? .6 : 1, d: root + (R() < .14 ? 5 : R() < .1 ? 3 : 0), len: this._pick([1, 2, 2, 3]), dirt: sun.dirt, open: .3 + .7 * busy });
      const sn = section === 3 ? (s === 8 ? 1 : this.snare[s] * .4) : this.snare[s];
      if (bar > 0 && sn && !breath) add({ k: 'snare', at: 0, v: sn > .95 ? 1 : .35 * sn + .1, rate: 1 });
      if (fill && R() < .55) { const n = this._pick([2, 3, 4, 6]), dir = R() < .5 ? .06 : -.05; for (let q = 0; q < n; q++) add({ k: 'snare', at: q / n, v: .2 + .3 * q / n, rate: 1.1 + dir * q }); }
      if (euclid(this.hatLen, 16, s) || R() < .15 + .45 * busy) {
        const n = R() < .06 + .16 * busy ? this._pick([2, 3, 4]) : 1;
        for (let q = 0; q < n; q++) add({ k: 'hat', at: q / n, v: (s % 4 === 2 ? .9 : .5) * (.7 + .3 * R()) * (1 - .15 * q), open: n === 1 && s % 8 === 6 && R() < .5 });
      }
    }

    // le frasi dei corpi; con tante voci ciascuna si dirada
    const crowd = Math.min(1, Math.sqrt(3 / all.length));
    for (const v of all) {
      const lead = v !== sun, k = Math.max(1, Math.round(v.len * (lead ? .18 + .42 * v.pull : .2) * crowd)), pos = (((i + Math.floor(v.turn / TAU * v.len)) % v.len) + v.len) % v.len;
      const hit = euclid(k, v.len, pos); if (!hit && !v.cross) continue;
      const roll = R() < .03 + .25 * v.dirt + .2 * this.wave + (v.cross ? .3 : 0), n = roll ? this._pick([2, 3, 4]) : 1, bend = roll ? this._pick([0, 0, 1, -1]) : 0;
      const d = fit(v.deg + v.cell[pos % 8] + root + (v.role === 'ice' ? 10 : v.role === 'rock' ? 5 : v.role === 'hole' ? -5 : 0));
      for (let q = 0; q < n; q++) add({
        k: 'note', role: v.role, slot: v.slot, at: q / n, v: (v.cross ? 1 : pos ? .55 + .2 * R() : .85) * (1 - .12 * q), d: d + bend * q,
        len: n > 1 ? 1 / n : v.cross ? 3 : this._pick([1, 1, 2]), mod: v.by ? v.by.deg : v.deg + 5, pull: v.pull,
      });
      v.cross = false;
    }
    return out;
  }
}
