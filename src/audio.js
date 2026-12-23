// Effetti sonori sintetizzati con Web Audio: nessun file.
//  - esplosioni: colpo grave il cui tono precipita, boato di rumore turbolento, detriti che ricadono
//  - urti: colpi di pietra calcolati per sintesi modale (poche risonanze disordinate e molto smorzate) e ghiaia che rotola
//  - buchi neri, tagli e creazione: voci da synth modulare, basse e intonate
// Niente sotto i 30-40 Hz e poco sopra i 2000: si sente anche dalle casse piccole, senza schiocchi acuti.
// I browser permettono l'audio solo dopo un gesto: il contesto nasce alla prima chiamata di unlock().
import { clamp } from './physics.js';
import { Ambience } from './ambience.js';
import { Idm, jetSound } from './idm.js';

const VOICES = 22;                      // oltre questo numero i suoni minori si saltano
const SCALE = [0, 3, 5, 7, 10];         // pentatonica minore: le voci da synth restano intonate fra loro
const note = f => {                     // grado della scala di La più vicino a f
  const s = 12 * Math.log2(f / 55), o = Math.floor(s / 12), all = [...SCALE, 12].map(k => k + 12 * o);
  return 55 * 2 ** (all.reduce((a, b) => Math.abs(b - s) < Math.abs(a - s) ? b : a) / 12);
};

export class Sound {
  constructor(make = () => new AudioContext()) {
    this.make = make; this.ctx = null; this.on = true; this.music = true; this.style = 'ambiente'; this.failed = false;
    this.voices = 0; this.energy = 0; this.next = { spark: 0, accrete: 0, impact: 0, pebble: 0 }; this.eaten = 0;
    this.view = { x: 0, y: 0, zoom: 1, w: 1, h: 1 };
  }

  unlock() {
    if (!this.on || this.failed) return;
    this._session('playback');
    if (!this.ctx) try { this.ctx = this.make(); this._build(); } catch (e) { console.warn('audio non disponibile', e); this.failed = true; return; }
    if (this.ctx.state !== 'running') this.ctx.resume?.()?.catch?.(() => {});
  }
  setOn(on) {
    this.on = on; this.energy = 0;
    if (this.ctx) this.out.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, .02);
    if (on) this.unlock(); else this._session('auto');
  }
  // su iPhone e iPad Web Audio tace quando la suoneria è in silenzioso, a meno di dichiararsi una riproduzione vera e propria
  _session(type) { const s = globalThis.navigator?.audioSession; if (s && s.type !== type) try { s.type = type; } catch { /* tipo non ammesso */ } }
  setMusic(on) { this.music = on; this._mix(); }
  // 'ambiente' o 'idm': la modalità IDM prende il posto sia del sottofondo sia degli effetti
  setStyle(style) { this.style = style; this._mix(); }
  get idm() { return this.music && this.style === 'idm'; }
  _mix() {
    if (!this.amb) return;
    const idm = this.idm, amb = this.music && !idm;
    if (idm) this.beat ??= new Idm(this.ctx, this.out);
    this.amb.set(amb ? 1 : 0, amb ? 1.2 : .3); this.beat?.set(idm ? 1 : 0);
  }
  setVisible(v) { if (this.ctx) v ? this.unlock() : this.ctx.suspend(); }
  get ready() { return this.on && !!this.ctx && this.ctx.state === 'running'; }

  _build() {
    const c = this.ctx, sr = c.sampleRate, gain = v => { const g = c.createGain(); g.gain.value = v; return g; };
    this.bus = gain(.8); this.out = gain(1);
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -12; comp.knee.value = 10; comp.ratio.value = 8; comp.attack.value = .003; comp.release.value = .3;
    // saturazione dolce: più esplosioni insieme non superano mai il fondo scala
    const clip = c.createWaveShaper(); clip.curve = Float32Array.from({ length: 1025 }, (_, i) => { const x = i / 512 - 1; return 1.4 * (x - x ** 3 / 3); });
    const filt = (type, f, q = .7) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const low = filt('highpass', 40), high = filt('lowpass', 2400, .5);   // i due estremi dello spettro, per tutti i suoni
    this.bus.connect(high).connect(low).connect(comp).connect(this.out).connect(clip).connect(c.destination);
    this.fold = Float32Array.from({ length: 1025 }, (_, i) => Math.sin((i / 512 - 1) * Math.PI * 1.5));   // ripiegatore d'onda
    // coda ampia e scura
    const ir = c.createBuffer(2, sr * 2.4, sr);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let l = 0; for (let i = 0; i < d.length; i++) { const u = i / d.length; l += (Math.random() * 2 - 1 - l) * (.5 - .42 * u); d[i] = l * (1 - u) ** 3; } }
    const rev = c.createConvolver(); rev.buffer = ir; this.send = gain(.3); this.send.connect(rev).connect(comp);

    this.white = c.createBuffer(1, sr * 2, sr); const w = this.white.getChannelData(0);
    for (let i = 0; i < w.length; i++) w[i] = Math.random() * 2 - 1;
    // rumore bruno: due giri sullo stesso rumore, così la fine si salda con l'inizio
    const brown = c.createBuffer(1, w.length, sr), b = brown.getChannelData(0);
    for (let k = 0, v = 0; k < 2 * w.length; k++) { v = v * .985 + w[k % w.length] * .12; b[k % w.length] = v; }
    this.sat = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 2.4) / Math.tanh(2.4));   // saturazione
    // rumore dell'esplosione: bruno e bianco insieme, con un'intensità irregolare come una palla di fuoco
    this.fire = c.createBuffer(1, w.length, sr); const f = this.fire.getChannelData(0);
    for (let k = 0, slow = 0, aim = 1; k < f.length; k++) { if (k % 1500 === 0) aim = .45 + Math.random() * .9; slow += (aim - slow) * .003; f[k] = (b[k] * .75 + w[k] * .3) * slow; }
    this.rocks = Array.from({ length: 14 }, () => this._rock());
    this.gravel = this._gravel();
    // rotolio continuo degli urti
    this.rumble = gain(0); this.cut = filt('lowpass', 300);
    const src = c.createBufferSource(); src.buffer = this.gravel; src.loop = true; src.connect(this.cut).connect(this.rumble).connect(this.bus); src.start();
    // soffio continuo dei getti: rumore turbolento in una banda stretta, che si apre con la potenza
    this.jet = gain(0); this.jetCut = filt('bandpass', 300, 1.1); this.jetPan = c.createStereoPanner();
    const fire = c.createBufferSource(); fire.buffer = this.fire; fire.loop = true; fire.connect(this.jetCut).connect(this.jet).connect(this.jetPan).connect(this.bus); this.jetPan.connect(this.send); fire.start();
    this.amb = new Ambience(c, this.out); this._mix();
  }

  // un colpo di pietra: contatto brevissimo, risonanze non armoniche che si spengono in centesimi di secondo, uno o due rimbalzi
  _rock() {
    const sr = this.ctx.sampleRate, R = Math.random, buf = this.ctx.createBuffer(1, Math.round(sr * .5), sr), d = buf.getChannelData(0), base = 170 + 190 * R();
    const hit = (at, amp) => {
      const i0 = Math.round(at * sr), f0 = base * (.85 + .4 * R());
      [1, 1.23, 1.61, 1.94, 2.38, 2.83, 3.4, 4.1, 5.2].forEach((ratio, k) => {
        const f = f0 * ratio * (.9 + .2 * R()), a = amp * (.4 + .6 * R()) / (1 + .3 * k), tau = sr * (.009 + .009 * R()) / (1 + .22 * k), wv = 2 * Math.PI * f / sr;
        for (let i = 0; i < tau * 6 && i0 + i < d.length; i++) d[i0 + i] += a * Math.sin(wv * i) * Math.exp(-i / tau) * Math.min(1, i / (sr * .0012));
      });
      for (let i = 0, l = 0; i < sr * .06 && i0 + i < d.length; i++) { l += (R() * 2 - 1 - l) * .16; d[i0 + i] += amp * 5 * l * Math.exp(-i / (sr * .012)) * Math.min(1, i / (sr * .0012)); }   // sfregamento
    };
    hit(0, 1); let at = 0;
    for (let k = 0, n = (R() * 3) | 0; k < n; k++) hit(at += .03 + .09 * R(), .5 * .6 ** k * (.5 + .5 * R()));
    let l = 0, l2 = 0, pk = 0; for (let i = 0; i < d.length; i++) { l += (d[i] - l) * .15; l2 += (l - l2) * .15; d[i] = l2; pk = Math.max(pk, Math.abs(l2)); }   // toglie gli acuti
    for (let i = 0; i < d.length; i++) d[i] *= Math.min(1, (d.length - i) / (sr * .02)) / pk;
    return buf;
  }
  // ghiaia: centinaia di colpi sovrapposti, in anello
  _gravel() {
    const sr = this.ctx.sampleRate, R = Math.random, buf = this.ctx.createBuffer(1, sr * 4, sr), d = buf.getChannelData(0);
    for (let k = 0; k < 420; k++) {
      const s = this.rocks[(R() * this.rocks.length) | 0].getChannelData(0), at = (R() * d.length) | 0, rate = .55 + .8 * R(), a = .08 + R() ** 4;
      for (let i = 0; i * rate < s.length - 1; i++) d[(at + i) % d.length] += a * s[(i * rate) | 0];
    }
    let e = 0; for (const v of d) e += v * v; e = .25 / Math.sqrt(e / d.length); for (let i = 0; i < d.length; i++) d[i] *= e;
    return buf;
  }

  // una voce: volume e lato dipendono da dove avviene l'evento rispetto allo schermo
  _voice(x, y, wet = 1) {
    const c = this.ctx, p = c.createStereoPanner(), g = c.createGain(), { gain, pan } = this._place(x, y);
    p.pan.value = pan; g.gain.value = gain; g.connect(p); p.connect(this.bus);
    if (wet) { const s = c.createGain(); s.gain.value = wet; p.connect(s).connect(this.send); }
    return g;
  }
  _place(x, y) {
    const { x: cx, y: cy, zoom, w, h } = this.view, dx = (x - cx) * zoom / (w / 2), dy = (y - cy) * zoom / (h / 2), off = Math.max(0, Math.abs(dx) - 1, Math.abs(dy) - 1);
    return { pan: clamp(dx, -1, 1) * .7, gain: clamp((zoom / .4) ** .3, .5, 1.2) / (1 + 2 * off * off) };
  }
  // inviluppo di volume; src è la sorgente che, finendo, libera la voce, node ciò che si ascolta
  _play(src, node, dst, t, dur, vol, atk, hold = 0) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + atk); g.gain.setValueAtTime(vol, t + atk + hold); g.gain.exponentialRampToValueAtTime(vol * .001, t + dur);
    node.connect(g).connect(dst); this.voices++;
    src.onended = () => { this.voices--; g.disconnect(); };
    src.start(t, ...(src.loop ? [Math.random() * 1.9] : [])); src.stop(t + dur + .02);
  }
  // filtro passa basso risonante che si chiude insieme al volume, come un low pass gate
  _gate(t, dur, [c0, c1], q) {
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = q;
    f.frequency.setValueAtTime(c0, t); f.frequency.exponentialRampToValueAtTime(c1, t + dur * .8); return f;
  }
  // Voce modulare: oscillatore a f = [frequenze lungo la durata], modulato in frequenza (ratio, index), ripiegato e filtrato.
  _synth(dst, t, { f, dur, vol, atk = .012, type = 'sine', ratio = 1, index = 0, fold = .3, cut = [800, 90], q = 3, wob = 0, wobHz = 6 }) {
    const c = this.ctx, end = t + dur + .02, o = c.createOscillator(), aux = [];
    const glide = (p, k = 1) => { p.setValueAtTime(f[0] * k, t); for (let i = 1; i < f.length; i++) p.exponentialRampToValueAtTime(f[i] * k, t + dur * i / (f.length - 1)); };
    o.type = type; glide(o.frequency);
    if (index) {
      const m = c.createOscillator(), g = c.createGain(); glide(m.frequency, ratio);
      g.gain.setValueAtTime(index * f[0], t); g.gain.exponentialRampToValueAtTime(index * f[0] * .02, t + dur * .7);
      m.connect(g).connect(o.frequency); aux.push(m);
    }
    const drive = c.createGain(), sh = c.createWaveShaper(), lp = this._gate(t, dur, cut, q); drive.gain.value = fold; sh.curve = this.fold;
    if (wob) { const l = c.createOscillator(), g = c.createGain(); l.frequency.setValueAtTime(wobHz, t); l.frequency.exponentialRampToValueAtTime(wobHz * .35, t + dur); g.gain.value = wob; l.connect(g).connect(lp.detune); aux.push(l); }
    for (const a of aux) { a.start(t); a.stop(end); }
    o.connect(drive).connect(sh).connect(lp); this._play(o, lp, dst, t, dur, vol, atk);
  }
  // soffio scuro: rumore sotto un filtro risonante
  _breath(dst, t, { dur, vol, atk = .03, cut, q = 2 }) {
    const s = this.ctx.createBufferSource(), lp = this._gate(t, dur, cut, q); s.buffer = this.white; s.loop = true;
    s.connect(lp); this._play(s, lp, dst, t, dur, vol, atk);
  }

  // boato: k = taglia, loud = forza, bright = quanto è squillante l'inizio (1 esplosione, meno per un tonfo)
  _boom(v, t, k, loud, dur, bright = 1) {
    const c = this.ctx, sat = c.createWaveShaper(), level = c.createGain(), f = 230 / k ** .35; sat.curve = this.sat; level.gain.value = .85; sat.connect(level).connect(v);
    const loop = buffer => { const s = c.createBufferSource(); s.buffer = buffer; s.loop = true; return s; };
    // il tono precipita, poi continua a scendere piano
    const o = c.createOscillator();
    o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * .42, t + .06 + .1 * dur); o.frequency.exponentialRampToValueAtTime(Math.max(38, f * .19), t + dur * .75);
    this._play(o, o, sat, t, dur * .95, .85 * loud, .004, .1);
    // il boato si scurisce mentre si allontana
    const s = loop(this.fire), lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = .8;
    lp.frequency.setValueAtTime(2600 * bright, t); lp.frequency.exponentialRampToValueAtTime(620 * bright ** .6, t + .22); lp.frequency.exponentialRampToValueAtTime(110, t + dur * .85);
    s.connect(lp); this._play(s, lp, sat, t, dur, 1.1 * loud, .005, .07);
    // detriti
    const g = loop(this.gravel), gl = c.createBiquadFilter(); gl.type = 'lowpass'; gl.frequency.value = 750; g.playbackRate.value = .75; g.connect(gl);
    this._play(g, gl, v, t + .1, dur * 1.25, .55 * loud, .3, .15 * dur);
  }

  // ------------------------------------------------------------ eventi della simulazione
  event(e) {
    if (!this.ready) return;
    if (this.idm) { this.beat.event(e, e.type === 'slice' ? this._place(e.x0 / 2 + e.x1 / 2, e.y0 / 2 + e.y1 / 2) : this._place(e.x, e.y)); return; }
    const t = this.ctx.currentTime, R = Math.random;
    if (e.type === 'explosion') {
      const k = clamp(e.R / 110, .3, 1.8), p = Math.sqrt(e.power);
      this._boom(this._voice(e.x, e.y, 1.3), t, k, Math.min(1, .5 + .4 * p), Math.min(4.5, .9 + 1.5 * k * p));
    } else if (e.type === 'slice') {
      // filtro che si apre e si richiude su un dente di sega basso
      const v = this._voice(e.x0 / 2 + e.x1 / 2, e.y0 / 2 + e.y1 / 2);
      this._synth(v, t, { f: [98, 147, 65], dur: .6, vol: .5, atk: .05, type: 'sawtooth', fold: .28, cut: [1100, 130], q: 9, ratio: .5, index: .5 });
      this._breath(v, t, { dur: .4, vol: .3, atk: .06, cut: [800, 160], q: 5 });
    } else if (e.type === 'merge') {
      // il "chirp" delle onde gravitazionali: la frequenza sale fino al contatto, poi il colpo
      const v = this._voice(e.x, e.y, 1.6), b = t + .72;
      this._synth(v, t, { f: [44, 62, 260], dur: .8, vol: .45, atk: .6, ratio: 2, index: .6, fold: .45, cut: [300, 1000], q: 4 });
      this._boom(v, b, 1.7, 1, 3.6);
    } else if (e.type === 'jet') {
      // l'accensione: una spinta grave che sale, poi il soffio
      const v = this._voice(e.x, e.y, 1.2), f = note(clamp(80 * (40 / e.R) ** .4, 50, 130));
      this._synth(v, t, { f: [f * .5, f, f * 2], dur: 1.4, vol: .32 + .16 * e.power, atk: .12, type: 'sawtooth', fold: .3, cut: [180, 900], q: 5, ratio: .5, index: .4 });
      this._breath(v, t, { dur: 1.8, vol: .3, atk: .1, cut: [1500, 220], q: 2 });
    } else if (e.type === 'accrete') {
      // bolla: la nota sale e ricade
      this.eaten += e.n;
      if (t < this.next.accrete || this.voices > VOICES) return;
      const f = note(clamp(92 * (40 / e.R) ** .4, 55, 165)) * (R() < .3 ? 1.5 : 1);
      this._synth(this._voice(e.x, e.y, .8), t, { f: [f * .8, f * 1.5, f * .75], dur: .24 + .12 * R(), vol: Math.min(.2, .05 + .025 * Math.sqrt(this.eaten)), atk: .03, fold: .68, cut: [760, 190], q: 4 });
      this.next.accrete = t + .11 + .1 * R(); this.eaten = 0;
    } else if (e.type === 'spark') {
      // pietre che si scontrano, più grosse quanto più l'urto è violento
      const hit = Math.min(2.5, (e.s / 200) ** 1.5);
      this.energy += hit * this._place(e.x, e.y).gain;
      if (t < this.next.spark || this.voices > VOICES) return;
      const a = this._activity(); if (a < .05) return;
      this._stone(this._voice(e.x, e.y, .2), t, (.75 + .5 * R()) / (1 + .18 * hit), a * (.08 + .055 * hit + .04 * R()));
      this.next.spark = t + .06 + .16 * R() ** 2;
    } else if (e.type === 'impact') {
      // due corpi si scontrano: tonfo grave secondo massa e velocità, poi pietre che si assestano
      const k = clamp(e.R / 80, .15, 1.6), force = clamp((e.v - 12) / 150, 0, 1) ** .7, loud = force * Math.min(1, .25 + .75 * k);
      const gate = k > .3 ? 'impact' : 'pebble';   // i frammenti piccoli, spesso a decine, si diradano
      if (loud < .05 || t < this.next[gate]) return;
      const v = this._voice(e.x, e.y, .8);
      if (k > .3) this._boom(v, t, Math.max(1.2, 1.3 * k), .8 * loud, .7 + 1.3 * k * force, .4);
      for (let i = 0, n = 2 + Math.round(5 * loud); i < n; i++) this._stone(v, t + (i ? .5 * R() * (.3 + k) : 0), (.5 + .4 * R()) / (.8 + .4 * k), (i ? .1 + .12 * R() : .3) * (.35 + .65 * loud) * (k > .3 ? 1 : .5));
      this.next[gate] = t + (k > .3 ? .5 : .3 + .3 * R());
    }
  }
  _stone(dst, t, rate, vol) {
    const s = this.ctx.createBufferSource(); s.buffer = this.rocks[(Math.random() * this.rocks.length) | 0]; s.playbackRate.value = rate;
    this._play(s, s, dst, t, 1.2, vol, .001, .7);
  }
  // quanto è vivo lo sciame di urti, da 0 a 1: pochi granelli isolati che si assestano non devono sentirsi
  _activity() { return clamp((this.energy - 3) / 8, 0, 1); }

  // --------------------------------------------------------------- azioni del giocatore
  _pitch(m) { return note(clamp(125 * (1e6 / m) ** .16, 62, 250)); }
  create(m, x, y) {
    if (!this.ready) return;
    if (this.idm) { this.beat.create(m, this._place(x, y)); return; }
    const t = this.ctx.currentTime, f = this._pitch(m), v = this._voice(x, y);
    this._synth(v, t, { f: [f * .7, f, f], dur: .5, vol: .34, atk: .02, ratio: 2, index: .5, fold: clamp(.42 * (130 / f) ** .8, .35, .75), cut: [950, 170], q: 4 });
    this._synth(v, t + .07, { f: [f * 1.5, f * 1.5], dur: .45, vol: .16, atk: .03, fold: .35, cut: [800, 150], q: 3 });
  }
  remove(m, x, y) {
    if (!this.ready) return;
    if (this.idm) { this.beat.remove(m, this._place(x, y)); return; }
    const f = this._pitch(m);
    this._synth(this._voice(x, y), this.ctx.currentTime, { f: [f, f * .9, Math.max(42, f * .5)], dur: .45, vol: .34, atk: .015, ratio: 1.5, index: .5, fold: .4, cut: [800, 100], q: 5 });
  }

  // una volta per fotogramma: aggiorna il punto d'ascolto, il sottofondo e il rotolio degli urti
  frame(view, dt, world) {
    this.view = view;
    if (!this.ready) return;
    if (this.music && world) this.idm ? this.beat.frame(world, dt, (x, y) => this._place(x, y)) : this.amb.frame(view, world, dt);
    this.energy *= Math.exp(-dt * 6);
    const j = !this.idm && world?.flow > 0 ? jetSound(world, (x, y) => this._place(x, y)) : { level: 0, pan: 0 }, now = this.ctx.currentTime;
    this.jet.gain.setTargetAtTime(.5 * j.level, now, .12); this.jetCut.frequency.setTargetAtTime(220 + 420 * j.level, now, .2); if (j.level) this.jetPan.pan.setTargetAtTime(j.pan, now, .1);
    const a = this._activity() * (1 - Math.exp(-this.energy * .03)), t = this.ctx.currentTime;
    this.rumble.gain.setTargetAtTime(.1 * a, t, .09); this.cut.frequency.setTargetAtTime(260 + 500 * a, t, .15);
  }
}
