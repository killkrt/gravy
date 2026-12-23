// La partitura della modalità IDM: legge i corpi in scena e a ogni sedicesimo dice che cosa suonare. Nessun suono qui: lo fa idm.js.
// È musica scura e senza batteria: il passo si sente solo dall'intreccio delle frasi.
//  - il corpo più massiccio è il basso, lungo e profondo; le stelle tengono gli accordi
//  - ogni altro corpo ripete una frase tutta sua, lunga un numero di passi diverso dalle altre: insieme fanno un poliritmo.
//    L'orbita fa ruotare la frase, e ogni sedicesimo di giro suona un accento e ne cambia una nota
//  - di che granelli è fatto il suono di un corpo lo decide il corpo stesso, istante per istante: vedi traits
//  - a ogni cresta le onde gravitazionali fanno parlare la gola (growl.js); esplosioni e fusioni zittiscono le frasi: resta il basso, poi una marea le riporta
import { clamp } from './physics.js';
import { MOODS } from './growl.js';

const TAU = 2 * Math.PI, KEEP = 3, SECTORS = 16, TOP = 19;
export const SLOTS = 8;
// La, Si, Do, Mi, Fa: minore, con due semitoni che stridono. Cinque note per ottava; grado 0 = La grave
const SCALE = [0, 2, 3, 7, 8];
export const pitch = d => 55 * 2 ** ((12 * Math.floor(d / 5) + SCALE[((d % 5) + 5) % 5]) / 12);
export const abyss = d => { let f = pitch(d); while (f > 62) f /= 2; while (f < 31) f *= 2; return f; };   // la stessa nota nell'ottava dei sub, da 31 a 62 Hz
const LENGTHS = [16, 12, 10, 14, 7, 9, 11, 5];          // passi della frase di ogni voce
const LEAPS = [0, 0, 0, 1, -1, 2, -2, 3, 5, -3];        // salti possibili dentro una frase
// basso e accordo: La minore con la nona, Fa con la quarta aumentata, Mi con la seconda minore, La sospeso su Fa, Do
const AM = [0, [5, 8, 11, 12]], F = [-1, [4, 7, 10, 11]], E = [-2, [3, 6, 9, 11]], AF = [0, [3, 7, 9, 11]], C = [2, [6, 8, 10, 14]];
const CHORDS = [AM, F, AM, E, AF, F, C, E];
const GROWLS = [[0, 6, 11], [0, 3, 8, 14], [2, 8, 10], [0, 7, 12], [0, 10]];   // passi della battuta in cui la gola può parlare, se l'onda è forte
const DENSITY = [.7, 1, .4, .85];                       // quanto sono fitte le frasi, otto battute alla volta
export const euclid = (k, n, i) => ((i * k) % n + n) % n < k;     // k note distribuite il più uniformemente possibile su n passi
const fit = d => { while (d > TOP) d -= 5; while (d < 0) d += 5; return d; };   // fra 55 e 700 Hz, saltando d'ottava
export const bpm = flow => 66 * Math.sqrt(flow);                  // il tempo della simulazione, attenuato: da 16 a 132

// I granelli di un corpo, chiesti di nuovo a ogni fotogramma. v è la sua voce, sun il corpo che domina.
//  attrazione -> quanti al secondo          raggio -> quanto durano e quanto si allargano
//  angolo d'orbita e rotazione -> il punto della materia sonora da cui si pescano
//  velocità -> quanto sono brillanti        calore -> quanto si sparpagliano e si scordano
//  si avvicina a chi lo attrae -> intonazione che sale; se ne allontana -> scende, e i granelli suonano al contrario
export function traits(v, sun) {
  const b = v.b, o = v.by?.b || sun || b, dx = b.x - o.x, dy = b.y - o.y, vx = b.vx - o.vx, vy = b.vy - o.vy, away = b === o ? 0 : (dx * vx + dy * vy) / (Math.hypot(dx, dy) + 1), hot = clamp(((b.heat || 0) - (v.role === 'star' ? 1 : .15)) / .9, 0, 1);
  const angle = b === o ? 0 : Math.atan2(dy, dx) / TAU;
  return {
    density: 7 + 34 * v.pull ** 1.3, size: clamp(.05 + b.R / 700, .06, .26), pos: angle + v.scan, spray: .03 + .5 * hot, wobble: 5 + 140 * hot ** 1.5,
    bright: clamp(Math.hypot(vx, vy) / 260, 0, 1), bend: clamp(-away * .6, -90, 90), back: away > 12, wide: clamp(b.R / 160, .1, .8), hot,
  };
}
// di che cosa è fatto il prossimo granello: la composizione del corpo fa da probabilità
export function stuffOf(b, r) { return b.hole ? 'hole' : r < b.star / b.count ? 'star' : r < (b.star + b.ice) / b.count ? 'ice' : b.count > 90 ? 'planet' : 'rock'; }

export class Score {
  constructor(random = Math.random) {
    this.random = random; this.voices = Array(SLOTS).fill(null); this.sun = null; this.step = 0; this.chord = AM; this.root = 0;
    this.slow = .06; this.wave = 0; this.grit = 0; this.gritPan = 0; this.eaten = 0; this.sinkPan = 0; this.drive = 0;
    this.hold = 0; this.tide = false; this.habit = 0; this.side = 0; this.crest = false; this.talk = GROWLS[0]; this.breath = 0;
  }
  _pick(a) { return a[(this.random() * a.length) | 0]; }

  // ------------------------------------------------------------------- ascolto
  // a ogni fotogramma: quanto è nuova l'onda che attraversa la vista (come in ripple.js, a un'onda continua ci si abitua)
  // sway: oscillazione media ai due lati dello schermo; quando cambia segno arriva una cresta
  listen(stir, dt, sway = 0) {
    const ref = .1 + .9 * this.slow, aim = stir ** 3 / (stir ** 3 + ref ** 3);
    this.slow += (stir - this.slow) * Math.min(1, dt / 14);
    this.wave += (aim - this.wave) * (1 - Math.exp(-dt / (aim > this.wave ? .05 : .7)));
    if (Math.abs(sway) > .02 && Math.sign(sway) !== this.side) { this.crest = this.side !== 0; this.side = Math.sign(sway); }
    this.grit *= Math.exp(-dt * 5); this.habit *= Math.exp(-dt / 5);
  }
  spark(s, pan, gain) { this.grit += Math.min(2.5, (s / 200) ** 1.5) * gain; this.gritPan = pan; }
  // Abitudine agli urti piccoli: restituisce quanto uno di forza v, da 0 a 1, sta in primo piano. I primi si sentono bene; se continuano
  // sprofondano, tranne i più forti; dopo una decina di secondi di quiete tornano come nuovi
  knock(v) { const near = v * v / (v * v + (.9 * this.habit) ** 2 + 1e-6); this.habit = Math.min(2.2, this.habit + .3 * v); return near; }
  // quanto gli urti si sono ormai fusi in un fruscio, da 0 a 1
  get worn() { return clamp((this.habit - .25) / 1.1, 0, 1); }
  accrete(n, pan) { this.eaten += n; this.sinkPan = pan; }
  // le frasi tacciono per `steps` passi, mentre una marea sale fino al loro rientro
  stop(steps) { this.hold = Math.max(this.hold, steps); }

  _role(b) { return b.hole ? 'hole' : b.star > b.count / 2 ? 'star' : b.ice > b.count / 2 ? 'ice' : b.count > 90 ? 'planet' : 'rock'; }
  _degree(m) {
    let d = clamp(Math.round(10 - 2.6 * Math.log10(m / 1e6)), 4, 14);
    while (this.voices.some(v => v && v.deg === d)) d++;
    return d;
  }

  // prima di ogni passo: chi suona, attorno a chi gira, quanto è attratto e quanto è caldo
  observe({ bodies, holes }, place) {
    const list = [...holes, ...bodies.filter(b => b.count > 14)].filter(b => b.alive).sort((a, b) => b.m - a.m), near = new Set(list.slice(0, SLOTS + KEEP));
    const had = this.voices.some(Boolean); this.sun = list[0] || null;
    this.voices = this.voices.map(v => v && near.has(v.b) ? v : null);
    if (had && !this.voices.some(Boolean)) { this.step = 0; this.breath = 0; this.hold = 0; this.tide = false; }   // scena nuova, brano nuovo
    for (const b of list.slice(0, SLOTS)) {
      if (this.voices.some(v => v?.b === b)) continue;
      const slot = this.voices.indexOf(null); if (slot < 0) break;
      this.voices[slot] = { b, slot, deg: this._degree(b.m), len: LENGTHS[slot], cell: Array.from({ length: 8 }, () => this._pick(LEAPS)), sector: null, center: null, turn: 0, scan: this.random() };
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
  // Suoni: { k: tipo, at: ritardo in passi da 0 a 1, v: forza, d: grado, len: durata in passi, ... }
  next() {
    const R = this.random, i = this.step++, s = i % 16, bar = Math.floor(i / 16);
    const out = [...this._bed(s, bar, i), ...this._phrases(s, bar, i), ...this._growl(s, i)];
    // urti e materia inghiottita: polvere di granelli, e toni che sprofondano
    const live = clamp((this.grit - 2) / 9, 0, 1);
    for (let q = 0; q < 2; q++) if (R() < live * .7) out.push({ k: 'dust', at: q / 2 + .4 * R(), v: .3 + .7 * R() * live, d: 9 + ((R() * 10) | 0), pan: clamp(this.gritPan + R() - .5, -1, 1) });
    if (this.eaten && i % 3 === 0) { out.push({ k: 'sink', at: this._pick([0, .25, .5]), v: Math.min(1, .3 + .1 * Math.sqrt(this.eaten)), d: this._pick([0, 3, 5, 7]) + this.root, pan: this.sinkPan }); this.eaten = 0; }
    return out;
  }

  // ciò che non si ferma mai: accordi e basso, due battute ciascuno
  _bed(s, bar, i) {
    const out = [], all = this.voices.filter(Boolean); if (!all.length) return out;
    const sun = all.find(v => v.b === this.sun) || all[0], chief = all.find(v => v !== sun) || sun;
    // l'armonia segue l'orbita del secondo corpo per massa, e cambia ogni quattro battute
    if (i % 64 === 0) { this.chord = CHORDS[(((Math.floor(chief.turn / TAU * 8) + bar / 4) % 8) + 8) % 8]; this.root = this.chord[0]; }
    const heavy = sun.b.hole ? 1 : clamp(Math.log10(sun.b.m / 1e6) / 1.6, 0, .9), bass = (d, len, v) => out.push({ k: 'bass', at: 0, v, d, len, heavy, dirt: sun.dirt, open: Math.max(this.drive, .5 * this.wave) });
    if (i % 32 === 0) {
      // gli accordi si dividono fra le stelle; se non ce ne sono, li tiene chi domina
      const who = all.filter(v => v.role === 'star'); if (!who.length) who.push(sun);
      this.chord[1].forEach((d, n) => { const v = who[n % who.length]; out.push({ k: 'pad', at: 0, d, v: v.role === 'star' ? 1 : .8, len: 32, open: v.pull, dark: v.b.hole }); });
      bass(this.root, 32, 1);
    } else if (s === 10 && bar % 2 && this.random() < .4) bass(this.root + this._pick([3, 5, 1]), 7, .6);
    return out;
  }

  // le onde: ogni cresta è un verso lungo; fra una e l'altra, se l'onda è forte, la gola risponde con versi brevi. Fra due versi riprende fiato
  _growl(s, i) {
    const R = this.random, p = clamp((this.wave - .12) / .5, 0, 1), crest = this.crest;
    if (!s) this.talk = this._pick(GROWLS);
    if (!p || !this.sun) { this.crest = false; return []; }
    if (i < this.breath || !(crest || (this.talk.includes(s) && R() < .12 + .6 * p))) return [];
    const len = crest ? this._pick([5, 6, 8]) : this._pick([2, 2, 3, 4]); this.crest = false; this.breath = i + len + this._pick([2, 3, 5]);
    return [{ k: 'growl', at: 0, v: (crest ? 1 : .6 + .25 * R()) * (.45 + .55 * p), d: this.root + this._pick([0, 0, 0, 0, 1, 3, 5]), len, mood: (R() * MOODS) | 0, power: p }];
  }

  // le frasi dei corpi; con tante voci ciascuna si dirada
  _phrases(s, bar, i) {
    const R = this.random, out = [], all = this.voices.filter(Boolean); if (!all.length) return out;
    if (this.hold) {
      if (!this.tide) { this.tide = true; out.push({ k: 'tide', at: 0, v: 1, d: this.root, len: this.hold }); }
      if (!--this.hold) this.tide = false;
      for (const v of all) v.cross = false;
      return out;
    }
    const crowd = Math.min(1, Math.sqrt(3 / all.length)) * DENSITY[Math.floor(bar / 8) % 4];
    for (const v of all) {
      const k = Math.max(1, Math.round(v.len * (v.b !== this.sun ? .14 + .34 * v.pull : .14) * crowd)), pos = (((i + Math.floor(v.turn / TAU * v.len)) % v.len) + v.len) % v.len;
      const hit = euclid(k, v.len, pos); if (!hit && !v.cross) continue;
      v.note = fit(v.deg + v.cell[pos % 8] + this.root + (v.role === 'ice' ? 5 : v.role === 'hole' ? -5 : 0));
      out.push({ k: 'note', role: v.role, slot: v.slot, at: 0, v: v.cross ? 1 : pos ? .5 + .25 * R() : .85, d: v.note, len: v.cross ? 9 : this._pick([3, 5, 7]), pull: v.pull });
      v.cross = false;
    }
    return out;
  }
}
