// Modalità IDM: al posto del sottofondo e degli effetti, una trama scura suonata dai corpi, senza batteria. La partitura è in score.js, qui le voci.
//  - ogni corpo è una nuvola di granelli (grains.js) che non tace mai del tutto: massa, raggio, orbita, velocità, attrazione, calore e composizione
//    ne decidono in ogni istante nota, durata, densità, timbro e ampiezza; il calore la manda anche in un riduttore di bit
//  - le onde gravitazionali fanno parlare una gola (growl.js), e tutto il resto le cede il passo
//  - sotto i 60 Hz c'è solo la corsia dei sub (sub.js), per cuffie e subwoofer
//  - esplosioni e fusioni squarciano la trama e inghiottono tutto, che riaffiora piano
//  - un urto piccolo è una manciata di granelli di pietra; se gli urti continuano ci si abitua, e si fondono in un fruscio scuro di ghiaia
// Attacchi morbidi, sala piccola e pochissima eco. Il fondo resta sotto i 2 kHz; il basso porta sempre armoniche che anche un telefono riproduce.
import { clamp } from './physics.js';
import { Grains } from './grains.js';
import { Growl } from './growl.js';
import { Sub } from './sub.js';
import { Score, SLOTS, bpm, pitch, abyss, traits, stuffOf } from './score.js';

const LEVEL = .52, AHEAD = .2;          // volume generale; secondi di anticipo con cui si programmano le note
const GRAINS = 170;                     // granelli al secondo: oltre, tutte le nuvole si sfoltiscono
const SETTLE = 135;                     // velocità sotto cui un urto fra granelli è solo assestamento
const LONGEST = 24;                     // secondi: al rallentatore accordi e basso non durano di più

// quanto e da che lato soffiano i getti in scena, da 0 a 1
export function jetSound(world, place) {
  let level = 0, side = 0, sum = 0;
  for (const h of world.holes) if (h.jet) { const p = place(h.x, h.y), v = h.jet.now * p.gain; level = Math.max(level, v); side += v * p.pan; sum += v; }
  return { level: Math.min(1, level), pan: sum ? side / sum : 0 };
}

export class Idm {
  constructor(ctx, out, random = Math.random) {
    const c = this.ctx = ctx, sr = c.sampleRate, R = random; this.random = random;
    const gain = v => { const g = c.createGain(); g.gain.value = v; return g; };
    const filt = (type, f, q = .5) => this._filter(type, f, q);
    const shape = f => { const w = c.createWaveShaper(); w.curve = Float32Array.from({ length: 2049 }, (_, i) => f(i / 1024 - 1)); return w; };
    this.score = new Score(random); this.grains = new Grains(c, random); this.at = 0; this.beat = .227; this.going = false; this.stone = 0; this.chip = 0; this.swarm = 0; this.jet = 0; this.plasma = null;

    // uscita: nastro (due ritardi che le onde allungano e accorciano), coperchio sugli acuti, compressore, volume
    this.gain = gain(0); this.mix = gain(1); this.lid = filt('lowpass', 1500);
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -18; comp.knee.value = 12; comp.ratio.value = 3; comp.attack.value = .03; comp.release.value = .4;
    const split = c.createChannelSplitter(2), merge = c.createChannelMerger(2); this.mix.channelCount = 2; this.mix.channelCountMode = 'explicit'; this.mix.connect(split);
    const wow = c.createOscillator(); wow.frequency.value = .31; wow.start();
    this.tape = [0, 1].map(side => { const d = c.createDelay(.1); d.delayTime.value = .025; wow.connect(gain(side ? .0012 : -.0012)).connect(d.delayTime); split.connect(d, side); d.connect(merge, 0, side); return d; });
    merge.connect(filt('highpass', 60, .7)).connect(this.lid).connect(comp).connect(this.gain).connect(out);

    // un'ombra di eco, un solo ritorno, e una sala corta e scura
    this.echo = gain(1); const eco = this.eco = c.createDelay(3), back = gain(.18); eco.delayTime.value = .68;
    this.echo.connect(filt('highpass', 200)).connect(eco); eco.connect(back).connect(eco);
    const ir = c.createBuffer(2, Math.round(sr * 2.8), sr);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let l = 0; for (let i = 0; i < d.length; i++) { const u = i / d.length; l += (R() * 2 - 1 - l) * (.4 - .34 * u); d[i] = l * Math.min(1, u * 60) * (1 - u) ** 3; } }
    const rev = c.createConvolver(); rev.buffer = ir; this.hall = gain(.45); this.hall.connect(rev).connect(filt('highpass', 120)).connect(this.mix);

    // tutto ciò che le esplosioni fanno abbassare passa da qui
    this.duck = gain(1); this.yield = gain(1); this.duck.connect(this.yield).connect(this.mix); this.low = gain(.4); this.low.connect(filt('highpass', 80, .7)).connect(this.duck);
    eco.connect(filt('lowpass', 1100)).connect(gain(.6)).connect(this.duck);
    // riduttore di bit: pochi gradini d'ampiezza
    this.crush = gain(3.5); this.crush.connect(shape(x => Math.round(Math.tanh(1.4 * x) * 5) / 5)).connect(filt('lowpass', 1300)).connect(gain(.24)).connect(this.duck);
    this.fold = shape(x => Math.sin(x * Math.PI * 1.5)).curve;
    this.pads = gain(0); this.pads.connect(this.duck); this.pads.connect(gain(.35)).connect(this.hall);
    // eventi: non passano né dal coperchio né dal compressore, che li schiaccerebbe al livello della trama
    this.fx = gain(1.15); this.fx.connect(filt('lowpass', 3400)).connect(filt('highpass', 60, .7)).connect(this.gain); this.fx.connect(gain(.35)).connect(this.hall);
    const pan = (v, to) => { const p = c.createStereoPanner(); p.pan.value = v; p.connect(to); return p; };
    this.strips = Array.from({ length: SLOTS }, () => {
      const low = filt('lowpass', 600, .8), level = gain(0), clean = gain(1), dirty = gain(0), ears = [pan(-.3, low), pan(.3, low)];
      low.connect(level); level.connect(clean).connect(this.duck); level.connect(dirty).connect(this.crush); level.connect(gain(.05)).connect(this.echo); level.connect(gain(.2)).connect(this.hall);
      return { ears, low, level, clean, dirty, voice: null, hum: null };
    });
    this.veil = filt('lowpass', 700, .6); this.veil.connect(this.pads); this.wide = [pan(-.75, this.veil), pan(.75, this.veil)];

    // ghiaia: dove finiscono gli urti a cui ci si è abituati. Sta dietro la trama, sotto i 500 Hz
    const far = filt('lowpass', 480, .5); far.connect(this.duck); far.connect(gain(.6)).connect(this.hall); this.gravel = [pan(-.6, far), pan(.6, far)]; this.scree = null; this.rustle = 0;

    // rumore bruno in anello, senza giunta (due giri sullo stesso rumore): il vuoto che respira, più aperto quanto più i corpi corrono
    this.dark = c.createBuffer(1, sr * 7, sr); const b = this.dark.getChannelData(0), w = Float32Array.from(b, () => R() * 2 - 1);
    for (let k = 0, v = 0; k < 2 * b.length; k++) { v = v * .98 + w[k % b.length] * .1; b[k % b.length] = v; }
    const src = c.createBufferSource(); src.buffer = this.dark; src.loop = true; this.air = filt('bandpass', 180, 1.4); this.airGain = gain(0);
    src.connect(this.air).connect(this.airGain).connect(this.pads); src.start();
    const slow = c.createOscillator(); slow.frequency.value = 1 / 29; slow.connect(gain(60)).connect(this.air.frequency); slow.start();
    // la gola non passa dal coperchio: le servono le armoniche alte
    this.growl = new Growl(c, this.dark, comp); this.throat = [pan(-.6, comp), pan(.6, comp)];
    this.sub = new Sub(c, this.gain);
  }

  set(level, tau = .3) { this.gain.gain.setTargetAtTime(level * LEVEL, this.ctx.currentTime, tau / 2); if (!level) { this.going = false; this.pads.gain.setTargetAtTime(0, this.ctx.currentTime, tau); this.growl.hush(tau); this.sub.hush(tau); } }

  // ---------------------------------------------------------------------- tempo
  // place(x, y) -> { pan, gain }: dove si sente ciò che accade in un punto del mondo
  frame(world, dt, place) {
    const t = this.ctx.currentTime, to = (p, v, tau) => p.setTargetAtTime(v, t, tau), S = this.score, { left, right, stir } = world.waves, on = world.flow > 0;
    S.listen(on ? stir : 0, dt, on ? (left + right) / 2 : 0);
    const ears = [left, right].map(v => Math.tanh(v / (.3 + .9 * S.slow))); this.growl.hear(...ears); this.sway = ears[0];
    ears.forEach((v, i) => to(this.tape[i].delayTime, .025 + .016 * S.wave * v, .04));
    if (on !== this.going) { this.going = on; to(this.pads.gain, on ? 1 : 0, on ? .4 : .5); to(this.low.gain, on ? .4 : 0, on ? .2 : .5); if (on) this.at = t + .04; else { this.growl.hush(); this.sub.hush(); for (const s of this.strips) to(s.level.gain, 0, .1); } }
    this.swarm *= Math.exp(-dt * 1.5); this.rustle += (S.worn * Math.min(1, this.swarm / 2.5) ** .5 - this.rustle) * (1 - Math.exp(-dt / .6));
    if (!on) { this.grains.sow(t + AHEAD, 1, true); return; }      // in pausa suonano solo le azioni del giocatore
    const busy = Math.max(S.drive, .6 * S.wave); to(this.lid.frequency, 1300 + 900 * busy, .8); to(this.airGain.gain, .1 + .16 * busy, 1.5); to(this.air.frequency, 170 + 240 * busy, 1.5);
    const beat = 15 / bpm(world.flow);                      // durata di un sedicesimo
    if (beat !== this.beat) { this.beat = beat; to(this.eco.delayTime, Math.min(2.9, 3 * beat), .25); }
    if (this.at < t - .03) this.at = t + .02;               // dopo un intoppo si riparte da adesso, senza rincorrere
    for (; this.at < t + AHEAD; this.at += beat) {
      S.observe(world, place);
      for (const h of S.next()) this[`_${h.k}`](h, this.at + beat * h.at, beat);
    }
    this.scree ??= this.grains.add({ dst: this.gravel, from: t, atk: .5, hold: Infinity, rel: 1, vol: .7, tone: () => pitch((this.random() * 7) | 0), ask: () => ({ density: 3 + 26 * this.rustle, size: .11, pos: this.random(), spray: 1, wobble: 350, bend: 0, back: this.random() < .5, level: this.rustle, stuff: () => 'rock' }) });
    const jet = jetSound(world, place); this.jet += (jet.level - this.jet) * (1 - Math.exp(-dt / .15));
    // getti: la gola del buco nero tenuta aperta, granelli fitti che salgono di densità e di nota con la potenza
    this.plasma ??= this.grains.add({ dst: this.throat, from: t, atk: .3, hold: Infinity, rel: 1, vol: .42, tone: () => pitch([2, 5, 7][(this.random() * 3) | 0]), ask: () => ({ density: 2 + 34 * this.jet, size: .09, pos: this.random(), spray: .5, wobble: 40 + 60 * this.jet, bend: 200 * this.jet, back: false, level: this.jet, stuff: () => 'hole' }) });
    this.sub.run(!!S.sun); this._follow(dt * world.flow, dt, place, to); this._sow(t);
  }

  // le qualità dei corpi, lette a ogni fotogramma, diventano filtro, lato, volume e granelli della loro pista
  _follow(step, dt, place, to) {
    const S = this.score;
    for (const s of this.strips) {
      const v = S.voices[this.strips.indexOf(s)];
      if (v !== s.voice) { if (s.hum) s.hum.off = true; s.voice = v; s.hum = null; }
      if (!v) { to(s.level.gain, 0, .3); continue; }
      const q = traits(v, S.sun), p = place(v.b.x, v.b.y); v.scan = (v.scan + step * (.015 + (v.b.spin || 0) * .08)) % 1; v.q = q;
      to(s.level.gain, 1.5 * p.gain, .1); s.ears.forEach((e, i) => to(e.pan, clamp(p.pan + (i ? q.wide : -q.wide), -1, 1), .1));
      to(s.low.frequency, Math.min(2600, pitch(v.note ?? v.deg) * 1.6 + 240 + 1500 * q.bright), .15);
      to(s.clean.gain, 1 - .7 * v.dirt, .1); to(s.dirty.gain, v.dirt, .1);
      // il mormorio: la nota più recente che non si spegne finché il corpo esiste. Tace sotto una marea
      s.hum ??= this._cloud(v, s.ears, { atk: 1.5, hold: Infinity, rel: 1, vol: .16, tone: () => pitch(v.note ?? v.deg), quiet: true });
    }
  }
  // nuvola suonata da un corpo. Più l'attrazione è forte, più granelli prendono la nota di chi attrae
  _cloud(v, dst, { from = this.ctx.currentTime, quiet = false, tone, ...rest }) {
    const R = this.random, S = this.score;
    return this.grains.add({ dst, from, ...rest, ask: () => { const q = v.q ?? traits(v, S.sun); return { ...q, density: q.density * (quiet ? .5 : 1), level: quiet && S.hold ? .15 : 1, stuff: () => stuffOf(v.b, R()) }; }, tone: () => { const f = tone(); if (!v.by || R() > .22 * v.pull) return f; let g = pitch(v.by.note ?? v.by.deg); while (g < f / 1.5) g *= 2; while (g > f * 2) g /= 2; return g; } });
  }
  // nuvola senza corpo, per eventi e azioni
  _puff(from, pan, stuff, { d, dur, vol, atk = .03, size = .09, density = 30, slide = 0, spray = .3, wobble = 25, back = false }) {
    this.grains.add({ free: true, dst: [this._pan(pan - .25), this._pan(pan + .25)], from, atk, hold: dur * .3, rel: dur * .7, vol, slide, tone: () => pitch(d), ask: () => ({ density, size, spray, wobble, back, pos: .3 + this.random() * .1, bend: 0, stuff: () => stuff }) });
  }
  _sow(t) {
    let sum = 0; for (const q of this.grains.clouds) if (!q.free && q.from < t + AHEAD) sum += q.ask().density;
    this.grains.sow(t + AHEAD, Math.min(1, GRAINS / (sum + 1)));
  }

  // ------------------------------------------------------------------------ voci
  _env(t, vol, atk, dur, hold = 0) {
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + atk);
    if (hold) g.gain.setValueAtTime(vol, t + atk + hold);
    g.gain.exponentialRampToValueAtTime(vol * .001, t + atk + hold + dur); return g;
  }
  // fa suonare le sorgenti da t a end; quando la prima finisce, la nota si stacca
  _run(list, last, t, end) {
    list[0].onended = () => last.disconnect();
    for (const o of list) { o.start(t, ...(o.buffer ? [this.random() * 6] : [])); o.stop(end); }
  }
  _osc(type, f) { const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f; return o; }
  _filter(type, f, q = .7) { const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }
  _pan(v) { const p = this.ctx.createStereoPanner(); p.pan.value = clamp(v, -1, 1); p.connect(this.fx); return p; }

  // basso: affiora piano e pulsa appena, una volta ogni quattro passi; più pesante è chi domina, più pulsa
  _bass({ v, d, len, heavy, dirt, open }, t, beat) {
    const c = this.ctx, f = pitch(d), dur = Math.min(LONGEST, len * beat), end = t + dur * 1.15, o = this._osc('sine', f), p = this._osc('sawtooth', 2 * f), lp = this._filter('lowpass', 220, 2), pre = c.createGain(), sh = c.createWaveShaper(), g = c.createGain(), pulse = c.createGain(), throb = this._osc('sine', 1 / (4 * beat)), depth = c.createGain();
    const vol = .34 * v * (.75 + .25 * heavy), rise = Math.min(1.2, dur * .2);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + rise); g.gain.setValueAtTime(vol, t + dur * .7); g.gain.linearRampToValueAtTime(0, end);
    if (len > 16) this.sub.note(t, abyss(d), heavy, 4 * beat);      // le note di passaggio restano sopra
    pulse.gain.value = .8; depth.gain.value = .1 + .18 * heavy; throb.connect(depth).connect(pulse.gain);
    // un telefono non dà i 55 Hz: la piega d'onda e un dente di sega all'ottava portano armoniche fra 200 e 900
    pre.gain.setValueAtTime(.4, t); pre.gain.linearRampToValueAtTime(.68 + .25 * dirt, t + dur * .45); pre.gain.linearRampToValueAtTime(.35, end); sh.curve = this.fold; p.detune.value = 7;
    lp.frequency.setValueAtTime(220, t); lp.frequency.exponentialRampToValueAtTime(520 + 500 * open, t + dur * .5); lp.frequency.exponentialRampToValueAtTime(200, end);
    const saw = c.createGain(); saw.gain.value = .42; o.connect(pre).connect(sh).connect(g); p.connect(lp).connect(saw).connect(g); g.connect(pulse).connect(this.low); this._run([o, p, throb], pulse, t, end + .03);
  }
  // accordi: granelli lunghi della materia di chi li tiene, che scorrono con la sua orbita
  _pad({ v, d, slot, len, open, dark }, t, beat) {
    const w = this.score.voices[slot], dur = Math.min(LONGEST, len * beat), stuff = dark ? 'hole' : 'star'; this.veil.frequency.setTargetAtTime(dark ? 480 : 620 + 700 * open, t, 1);
    this.grains.add({ dst: this.wide, from: t, atk: dur * .4, hold: dur * .4, rel: dur * .5, vol: .15 * v * (165 / pitch(d)) ** .3, tone: () => pitch(d), ask: () => ({ density: 8, size: .42, pos: (w?.q?.pos ?? 0) + d * .13, spray: .12, wobble: 9, bend: (w?.q?.bend ?? 0) * .3, back: false, stuff: () => stuff }) });
  }
  _note({ slot, v, d, len }, t, beat) {
    const w = this.score.voices[slot]; if (!w) return; const dur = clamp(len * beat, .5, 6);
    this._cloud(w, this.strips[slot].ears, { from: t, atk: Math.min(.5, .06 + dur * .15), hold: dur * .3, rel: dur * .7, vol: .62 * v, tone: () => pitch(d) });
  }
  // il verso delle onde: la gola, e attorno una nuvola di granelli della stessa materia che segue il campo
  _growl({ v, d, len, mood, power }, t, beat) {
    const dur = clamp(len * beat, .35, 3.2); this.growl.say(t, { f: pitch(d), dur, v: .62 * v, mood, power });
    this.sub.hit(t, { from: abyss(d) * 1.2, to: abyss(d), glide: .09 + .12 * dur, v: .44 * v, dur, atk: .03, soft: true });
    const y = this.yield.gain; y.cancelScheduledValues(t); y.setTargetAtTime(1 - .55 * v, t, .04); y.setTargetAtTime(1, t + dur * .85, .25);
    this.grains.add({ dst: this.throat, from: t, atk: .05, hold: dur * .6, rel: dur * .35, vol: .2 * v, tone: () => pitch(d + 5), ask: () => ({ density: 16 + 24 * power, size: .07, pos: .5 + .3 * (this.sway || 0), spray: .06 + .1 * power, wobble: 30, bend: 120 * (this.sway || 0), back: this.sway < 0, stuff: () => 'hole' }) });
  }
  _dust({ v, d, pan }, t) { v *= 1 - .85 * this.score.worn; this._puff(t, pan, 'rock', { d, dur: .25, vol: .16 * v, size: .05, density: 24, spray: 1, wobble: 60 }); }
  _sink({ v, d, pan }, t) { this._puff(t, pan, 'hole', { d: d + 2, dur: 1, vol: .22 * v, atk: .06, slide: -14 }); }
  // marea: rumore e un tono che salgono insieme e si spengono dove le frasi ricominciano
  _tide({ v, d, len }, t, beat) {
    const c = this.ctx, dur = clamp(len * beat, .5, LONGEST), s = c.createBufferSource(), lp = this._filter('lowpass', 120, 3), g = c.createGain(), o = this._osc('sawtooth', pitch(d + 5)), a = c.createGain(); s.buffer = this.dark; s.loop = true; a.gain.value = .12;
    lp.frequency.setValueAtTime(120, t); lp.frequency.exponentialRampToValueAtTime(1100, t + dur); lp.frequency.exponentialRampToValueAtTime(150, t + dur + .8);
    g.gain.setValueAtTime(.001, t); g.gain.exponentialRampToValueAtTime(.42 * v, t + dur); g.gain.exponentialRampToValueAtTime(.001, t + dur + .8);
    s.connect(lp); o.connect(a).connect(lp); lp.connect(g).connect(this.pads); this._run([s, o], g, t, t + dur + .85);
  }

  // ------------------------------------------------- eventi e azioni del giocatore
  event(e, { pan, gain }) {
    const t = this.ctx.currentTime + .005, S = this.score;
    if (e.type === 'spark') {
      // sotto questa soglia sono quasi sempre granelli che si assestano dentro un corpo, anche a decine al secondo: nulla che si veda, quindi nulla che si senta
      if (e.s < SETTLE) return;
      S.spark(e.s, pan, gain); this.swarm++; if (t < this.chip) return; const v = .5 + .5 * clamp((e.s - SETTLE) / 150, 0, 1), near = S.knock(v); this.chip = t + .04 + .06 * this.random() + .25 * (1 - near);
      this._stones(t, pan, 1.05 * v * gain, 1, near);
    } else if (e.type === 'jet') {
      this._puff(t, pan, 'hole', { d: 2, dur: 2.2, vol: .6 * gain * (.6 + .4 * e.power), atk: .3, slide: 17, density: 44, spray: .5, wobble: 40 });
      this._puff(t + .1, pan, 'rock', { d: 14, dur: 1.4, vol: .3 * gain, atk: .1, size: .05, slide: 9, spray: 1, wobble: 160 });
      this.sub.hit(t, { from: 34, to: 52, glide: 1, v: .4 * gain, dur: 1.6, atk: .1, soft: true });
    } else if (e.type === 'accrete') S.accrete(e.n, pan);
    else if (e.type === 'explosion') {
      const size = clamp(e.R / 110, .25, 1.8), k = size * Math.sqrt(e.power); this._burst(t, pan, Math.min(1, .55 + .4 * k) * gain, 1.3 + 1.9 * k, size);
      if (k > .3) this._swallow(t, gain * Math.min(1, .4 + k), .8 + k); if (k > .5) S.stop(k > 1.1 ? 16 : 8);
    } else if (e.type === 'merge') { this._burst(t, pan, gain, 7, 1.8); this._swallow(t, gain, 3); S.stop(24); }
    else if (e.type === 'impact') {
      const size = clamp(e.R / 80, .05, 1.6), small = size < .4; let v = clamp((e.v - 6) / 110, 0, 1) ** .6 * Math.min(1, .35 + .75 * size) * gain;
      // i frammenti cadono a decine: i piccoli si diradano, altrimenti farebbero un ritmo; uno grosso si sente sempre
      if (small) this.swarm++;
      if (v < .06 || (small && t < this.stone)) return; const near = small ? S.knock(v) : 1; this.stone = t + .09 + .22 * this.random() + .3 * (1 - near);
      this._stones(t, pan, v, 2 + 4 * size, near); if (small) v *= near;
      if (size > .25 && v > .1) { this._burst(t, pan, .75 * v, .7 + 1.5 * size * v, size); if (v > .5 && size > .6) this._swallow(t, .7 * v, .6); }
    } else if (e.type === 'slice') this._puff(t, pan, 'rock', { d: 12, dur: 1.5, vol: .6, density: 45, slide: -26, wobble: 40 });
  }
  // pietre: una manciata di granelli duri e brevi, tanto più gravi e numerosi quanto più grosso è l'urto (big da 1 a 8).
  // near: quanto è in primo piano. Più ci si è abituati, più il colpo è fioco, grave e smussato, fino a perdersi nella ghiaia
  _stones(t, pan, v, big, near = 1) {
    const far = 1 - near; v *= .06 + .94 * near; if (v < .02) return;
    this._puff(t, pan, 'rock', { d: Math.round(17 - 1.4 * big + 4 * this.random() - 10 * far), dur: .16 + .08 * big, vol: 1.1 * v, atk: .008 + .05 * far, size: .04 + .011 * big, density: 42, spray: 1, wobble: 170, slide: -3 });
  }
  // il resto sprofonda e riaffiora in qualche secondo
  _swallow(t, k, tau) { const d = this.duck.gain; d.cancelScheduledValues(t); d.setTargetAtTime(1 - .82 * Math.min(1, k), t, .025); d.setTargetAtTime(1, t + .4, tau); }
  // squarcio, per esplosioni e scontri. size: taglia di chi esplode, da 0 a 1,8. Tre strati, tutti con molto fra 200 e 1500 Hz, che si sente anche dal telefono:
  //  - un ruggito: dente di sega e sinusoide che precipitano nel ripiegatore, scossi da un rumore lento
  //  - un'ondata di rumore che si chiude
  //  - macerie: granelli di pietra e di gola che ricadono sempre più gravi
  _burst(t, pan, v, dur, size) {
    // più è grande, più affonda e più dura
    this.sub.hit(t, { from: 78 - 12 * size, to: 34 - 3.3 * size, glide: dur * .55, v: v * (.4 + .08 * size), dur: .5 + dur });
    const c = this.ctx, f = 210 / (.6 + size) ** .5, end = t + dur + .1, out = this._pan(pan * .5), gain = x => { const g = c.createGain(); g.gain.value = x; return g; };
    const o = this._osc('sine', f), w = this._osc('sawtooth', f), pre = gain(.9), sh = c.createWaveShaper(), lp = this._filter('lowpass', 2400, 2.5), g = this._env(t, .8 * v, .008, dur, .06), rough = gain(.75); sh.curve = this.fold;
    for (const q of [o, w]) { q.frequency.setValueAtTime(f, t); q.frequency.exponentialRampToValueAtTime(f * .45, t + .12 + .1 * dur); q.frequency.exponentialRampToValueAtTime(Math.max(34, f * .22), t + dur); }
    lp.frequency.setValueAtTime(2400, t); lp.frequency.exponentialRampToValueAtTime(900, t + .2 * dur); lp.frequency.exponentialRampToValueAtTime(170, t + dur);
    pre.gain.setValueAtTime(.95, t); pre.gain.linearRampToValueAtTime(.45, t + dur);
    const shake = c.createBufferSource(); shake.buffer = this.dark; shake.loop = true; shake.playbackRate.value = .25; shake.connect(gain(1.3)).connect(rough.gain);
    o.connect(pre); w.connect(gain(.35)).connect(pre); pre.connect(sh).connect(lp).connect(rough).connect(g).connect(out); this._run([o, w, shake], g, t, end);
    // letto tre volte più in fretta, il rumore bruno sale fra i medi
    const s = c.createBufferSource(), low = this._filter('lowpass', 2800, .7), n = this._env(t, 1.3 * v, .012, dur, .05); s.buffer = this.dark; s.loop = true; s.playbackRate.value = 3;
    low.frequency.setValueAtTime(2800, t); low.frequency.exponentialRampToValueAtTime(700, t + .25 * dur); low.frequency.exponentialRampToValueAtTime(140, t + dur); s.connect(low).connect(n).connect(out); this._run([s], n, t, end);
    this._puff(t + .03, pan, 'rock', { d: 13, dur: dur * 1.2, vol: .8 * v, atk: .02, size: .06, density: 40, slide: -20, spray: 1, wobble: 220 });
    this._puff(t + .02, pan, 'hole', { d: 6, dur, vol: .7 * v, atk: .05, size: .1, density: 24, slide: -15, spray: .5, wobble: 90 });
  }
  // una massa nuova è un accordo che si apre in arpeggio, una tolta lo richiude
  create(m, { pan, gain }) { this._chord(m, pan, gain, [0, 2, 3, 5]); }
  remove(m, { pan, gain }) { this._chord(m, pan, gain, [5, 3, 2, 0]); }
  _chord(m, pan, gain, steps) {
    const d = clamp(Math.round(8 - 2.6 * Math.log10(m / 1e6)), 3, 13) + this.score.root, t = this.ctx.currentTime + .005, stuff = m > 3e7 ? 'star' : 'planet', gap = Math.min(.25, this.beat * .6);
    steps.forEach((k, i) => this._puff(t + i * gap, pan, stuff, { d: d + k, dur: 1.3, vol: .22 * gain, size: .12, density: 22, spray: .15, wobble: 8, back: steps[0] > 0 }));
  }
}
