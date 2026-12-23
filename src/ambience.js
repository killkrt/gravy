// Sottofondo: un accordo grave e lento che respira, suonato dai corpi in scena.
//  - bordone: La, Mi, La, sempre presente, con battimenti lentissimi
//  - vento: rumore filtrato, più aperto quanto più i corpi corrono
//  - voci: i corpi più grandi tengono una nota ciascuno, grave se sono pesanti. L'orbita la modula: il volume
//    cresce e cala a ogni giro, l'intonazione oscilla per effetto Doppler, il timbro si apre quando il corpo accelera
//  - campane: un rintocco soffice quando un corpo passa in cima alla propria orbita
//  - onde gravitazionali: piegano tutto l'insieme e vi risvegliano un basso frattale (ripple.js)
// Tutto nella pentatonica minore di La, la stessa degli effetti: qualunque insieme di corpi resta consonante.
import { clamp } from './physics.js';
import { Ripple } from './ripple.js';

const STEPS = [0, 3, 5, 7, 10], SLOTS = 6;
const EVERY = .1;                       // secondi fra due aggiornamenti dei parametri
const LEVEL = .3;                       // volume generale: circa 20 dB sotto un'esplosione, si nota solo se lo si ascolta
export const degree = d => 55 * 2 ** ((12 * Math.floor(d / 5) + STEPS[((d % 5) + 5) % 5]) / 12);   // grado 0 = La grave

export class Ambience {
  constructor(ctx, out) {
    const c = this.ctx = ctx, sr = c.sampleRate, R = Math.random;
    const gain = v => { const g = c.createGain(); g.gain.value = v; return g; };
    const filt = (type, f, q = .5) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    this.gain = gain(0); this.wait = 0; this.bell = 0; this.flow = 0; this.wind = 0; this.track = new WeakMap();
    // sala enorme e scura: sette secondi di coda che si spegne negli acuti
    const ir = c.createBuffer(2, Math.round(sr * 7), sr);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let l = 0; for (let i = 0; i < d.length; i++) { const u = i / d.length; l += (R() * 2 - 1 - l) * (.3 - .26 * u); d[i] = l * Math.min(1, u * 60) * (1 - u) ** 2.6; } }
    const rev = c.createConvolver(); rev.buffer = ir; this.send = gain(.16);
    this.dry = gain(.55); this.send.connect(rev); this.ripple = new Ripple(c, this.send);
    const mix = filt('highpass', 45); rev.connect(mix); this.dry.connect(mix); mix.connect(filt('lowpass', 1700)).connect(this.ripple.input); this.ripple.output.connect(this.gain).connect(out);
    // timbro morbido, fra un organo lontano e una corda sfregata
    this.wave = c.createPeriodicWave(new Float32Array(8), Float32Array.from([0, 1, .42, .2, .11, .05, .03, .015]));
    const lfo = (hz, depth, param) => { const o = c.createOscillator(); o.frequency.value = hz; o.connect(gain(depth)).connect(param); o.start(c.currentTime); };
    const osc = (f, detune = 0) => { const o = c.createOscillator(); o.setPeriodicWave(this.wave); o.frequency.value = f; o.detune.value = detune; o.start(); return o; };

    // periodi incommensurabili: il bordone non si ripete mai uguale
    [[55, .075, 19], [82.41, .04, 27], [110, .035, 37]].forEach(([f, vol, period]) => {
      const g = gain(vol), lp = filt('lowpass', 260); osc(f, -3).connect(lp); osc(f, 3.5).connect(lp); lp.connect(g); g.connect(this.dry); g.connect(this.send);
      lfo(1 / period, vol * .55, g.gain); lfo(1 / (period * 1.7), 90, lp.frequency);
    });

    // rumore bruno in anello, senza giunta: due giri sullo stesso rumore
    const buf = c.createBuffer(1, sr * 9, sr), b = buf.getChannelData(0), w = Float32Array.from(b, () => R() * 2 - 1);
    for (let k = 0, v = 0; k < 2 * b.length; k++) { v = v * .98 + w[k % b.length] * .1; b[k % b.length] = v; }
    const src = c.createBufferSource(); src.buffer = buf; src.loop = true; this.air = filt('bandpass', 260, 1.1); this.airGain = gain(0);
    src.connect(this.air).connect(this.airGain); this.airGain.connect(this.dry); this.airGain.connect(this.send); src.start(); lfo(1 / 23, 70, this.air.frequency);

    this.slots = Array.from({ length: SLOTS }, (_, i) => {
      const lp = filt('lowpass', 300, .8), g = gain(0), pan = c.createStereoPanner(), o = [osc(110, -4), osc(110, 4)];
      for (const q of o) q.connect(lp); lp.connect(g).connect(pan); pan.connect(this.dry); pan.connect(this.send);
      lfo(1 / (7 + i * 1.9), 3, o[0].detune);                // piccole incertezze, come chi tiene una nota col fiato
      return { lp, g, pan, o, body: null, deg: 0, free: 0 };
    });
  }

  set(level, tau = 1.2) { this.gain.gain.setTargetAtTime(level * LEVEL, this.ctx.currentTime, tau); }

  // nota di un corpo: grave se pesante; se è già presa si sale al primo grado libero
  _degree(m) {
    let d = clamp(Math.round(9 - 2.6 * Math.log10(m / 1e6)), 3, 14);
    while (this.slots.some(s => s.body && s.deg === d)) d++;
    return d;
  }

  // view: inquadratura; world: { bodies, holes, flow, waves } con flow = velocità del tempo, 0 in pausa
  frame(view, world, dt) {
    this.ripple.frame(world.waves, this.flow, dt);
    this.wait -= dt; if (this.wait > 0) return;
    const step = EVERY - this.wait; this.wait = EVERY;
    const t = this.ctx.currentTime, to = (p, v, tau) => p.setTargetAtTime(v, t, tau);
    this.flow += ((world.flow > 0 ? 1 : 0) - this.flow) * .15;
    const list = [...world.holes, ...world.bodies.filter(b => b.count > 45)].filter(b => b.alive).sort((a, b) => b.m - a.m), sun = list[0];

    // le voci restano ai loro corpi finché questi vivono e contano ancora
    const top = new Set(list.slice(0, SLOTS)), near = new Set(list.slice(0, SLOTS + 3));
    for (const s of this.slots) if (s.body && !near.has(s.body)) { s.body = null; s.free = t + 2.5; to(s.g.gain, 0, .7); }
    for (const b of top) {
      if (this.slots.some(s => s.body === b)) continue;
      const s = this.slots.find(q => !q.body && t >= q.free); if (!s) break;
      s.deg = this._degree(b.m); s.body = b;
      for (const o of s.o) o.frequency.setValueAtTime(degree(s.deg), t);
    }

    let motion = 0, mass = 0;
    for (const s of this.slots) {
      const b = s.body; if (!b) continue;
      const vx = b.vx - (b === sun ? 0 : sun.vx), vy = b.vy - (b === sun ? 0 : sun.vy), v = Math.hypot(vx, vy);
      let k = this.track.get(b); if (!k) this.track.set(b, k = { v, up: null, rung: -9 });
      k.v += (v - k.v) * Math.min(1, step / 12);              // passo abituale: conta quanto se ne scosta
      const a = Math.atan2(b.y - sun.y, b.x - sun.x), swing = b === sun ? .3 : Math.sin(a), rush = clamp(v / (k.v + 4), .4, 2);
      const sx = (b.x - view.x) * view.zoom / (view.w / 2), sy = (b.y - view.y) * view.zoom / (view.h / 2), off = Math.max(0, Math.abs(sx) - 1, Math.abs(sy) - 1);
      const f = degree(s.deg), seen = 1 / (1 + 1.5 * off * off);
      to(s.g.gain, .085 * (110 / f) ** .35 * (.55 + .45 * swing) * seen * (.35 + .65 * this.flow), .6);
      to(s.lp.frequency, clamp(f * (1.3 + 1.1 * rush * rush + .7 * swing), 90, 1300), .5);
      to(s.pan.pan, clamp(sx, -1, 1) * .75, .3);
      for (let i = 0; i < 2; i++) to(s.o[i].detune, (i ? 4 : -4) + clamp(vy * .09, -28, 28), .35);
      if (b !== sun) { motion += b.m * Math.min(v, 400); mass += b.m; }
      // in cima all'orbita: la campana. Solo se il giro è vero, e mai due troppo vicine
      const up = Math.cos(a) > 0;
      if (b !== sun && k.up !== null && up !== k.up && swing > 0 && t - k.rung > 2.5 && t - this.bell > .8 && world.flow > 0) { k.rung = this.bell = t; this._bell(degree(s.deg + 5), clamp(sx, -1, 1) * .8, seen); }
      k.up = up;
    }
    this.wind += ((mass ? motion / mass : 0) - this.wind) * .06;
    const w = clamp(this.wind / 300, 0, 1) * this.flow;
    to(this.airGain.gain, .05 + .1 * w, 1.5); to(this.air.frequency, 220 + 380 * w, 1.5);
  }

  _bell(f, pan, vol) {
    const c = this.ctx, t = c.currentTime, p = c.createStereoPanner(), dry = c.createGain(); p.pan.value = pan; dry.gain.value = .5; p.connect(dry).connect(this.dry); p.connect(this.send);
    [[1, .05, 4.5], [2.003, .014, 2.6], [3.01, .005, 1.4]].forEach(([k, a, dur], i) => {
      const o = c.createOscillator(), g = c.createGain(); o.frequency.value = f * k;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a * vol, t + .09); g.gain.setTargetAtTime(0, t + .09, dur / 5);
      o.connect(g).connect(p); o.start(t); o.stop(t + dur); if (!i) o.onended = () => { p.disconnect(); dry.disconnect(); };
    });
  }
}
