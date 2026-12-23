// Modalità IDM: al posto del sottofondo e degli effetti, un tappeto ritmico suonato dai corpi. La partitura è in score.js, qui le voci.
//  - ogni corpo ha la sua pista: lato e volume seguono la posizione sullo schermo, il calore la manda in un riduttore di bit
//  - la nota di chi attrae un corpo ne modula in frequenza la voce, tanto più a fondo quanto più forte è l'attrazione
//  - la cassa fa abbassare tutto il resto; le onde gravitazionali stirano il nastro e prolungano gli echi
// A differenza del sottofondo arriva fino agli acuti: piatti e granelli vivono sopra i 5 kHz.
import { clamp } from './physics.js';
import { degree } from './ambience.js';
import { Score, SLOTS, bpm } from './score.js';

const LEVEL = .52, AHEAD = .2;          // volume generale; secondi di anticipo con cui si programmano le note
const LIVE = 70;                        // note insieme: oltre, quelle in più si saltano
const SWING = .14;                      // ritardo dei sedicesimi pari, in passi

export class Idm {
  constructor(ctx, out, random = Math.random) {
    const c = this.ctx = ctx, sr = c.sampleRate, R = random; this.random = random;
    const gain = v => { const g = c.createGain(); g.gain.value = v; return g; };
    const filt = (type, f, q = .7) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const shape = f => { const w = c.createWaveShaper(); w.curve = Float32Array.from({ length: 2049 }, (_, i) => f(i / 1024 - 1)); return w; };
    this.score = new Score(random); this.at = 0; this.count = 0; this.live = 0; this.beat = .163; this.going = false;

    // uscita: nastro (due ritardi che le onde allungano e accorciano), compressore, volume
    this.gain = gain(0); this.mix = gain(1);
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 4; comp.attack.value = .006; comp.release.value = .16;
    const split = c.createChannelSplitter(2), merge = c.createChannelMerger(2); this.mix.channelCount = 2; this.mix.channelCountMode = 'explicit'; this.mix.connect(split);
    const wow = c.createOscillator(); wow.frequency.value = .43; wow.start();
    this.tape = [0, 1].map(side => { const d = c.createDelay(.1); d.delayTime.value = .025; wow.connect(gain(side ? .0006 : -.0006)).connect(d.delayTime); split.connect(d, side); d.connect(merge, 0, side); return d; });
    merge.connect(filt('highpass', 32)).connect(comp).connect(this.gain).connect(out);

    // eco a rimbalzo di tre sedicesimi e sala
    this.echo = gain(1); this.feed = gain(.42);
    const eL = this.eL = c.createDelay(3), eR = this.eR = c.createDelay(3), pan = v => { const p = c.createStereoPanner(); p.pan.value = v; return p; };
    eL.delayTime.value = eR.delayTime.value = .49;
    this.echo.connect(filt('highpass', 260)).connect(eL); eL.connect(filt('lowpass', 3200)).connect(eR); eR.connect(this.feed).connect(eL);
    eL.connect(pan(-.7)).connect(this.mix); eR.connect(pan(.7)).connect(this.mix);
    const ir = c.createBuffer(2, Math.round(sr * 2.6), sr);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let l = 0; for (let i = 0; i < d.length; i++) { const u = i / d.length; l += (R() * 2 - 1 - l) * (.75 - .6 * u); d[i] = l * Math.min(1, u * 200) * (1 - u) ** 3; } }
    const rev = c.createConvolver(); rev.buffer = ir; this.hall = gain(.5); this.hall.connect(rev).connect(filt('highpass', 180)).connect(this.mix);

    // gruppi: batteria, basso, e tutto ciò che la cassa fa abbassare
    this.duck = gain(1); this.duck.connect(this.mix); this.drums = gain(.85); this.low = gain(.42); this.low.connect(this.duck);
    const glue = shape(x => Math.tanh(1.8 * x) / Math.tanh(1.8)); this.drums.connect(glue).connect(this.mix);
    this.drums.connect(gain(.05)).connect(this.hall); this.snap = gain(.2); this.snap.connect(this.echo);
    // riduttore di bit: pochi gradini d'ampiezza
    this.crush = gain(3.5); this.crush.connect(shape(x => Math.round(Math.tanh(1.4 * x) * 5) / 5)).connect(filt('lowpass', 5200)).connect(gain(.26)).connect(this.duck);
    this.fold = shape(x => Math.sin(x * Math.PI * 1.5)).curve;
    this.pads = gain(1); this.pads.connect(this.duck); this.pads.connect(gain(.7)).connect(this.hall);
    this.fx = gain(.8); this.fx.connect(this.mix); this.fx.connect(gain(.35)).connect(this.hall); this.fx.connect(gain(.2)).connect(this.echo);
    this.strips = Array.from({ length: SLOTS }, () => {
      const input = gain(0), p = pan(0), clean = gain(1), dirty = gain(0), echo = gain(.3);
      input.connect(p); p.connect(clean).connect(this.duck); p.connect(dirty).connect(this.crush); p.connect(echo).connect(this.echo); p.connect(gain(.25)).connect(this.hall);
      return { input, pan: p, clean, dirty, echo };
    });
    this.white = c.createBuffer(1, sr, sr); const w = this.white.getChannelData(0); for (let i = 0; i < w.length; i++) w[i] = R() * 2 - 1;
  }

  set(level, tau = .3) { this.gain.gain.setTargetAtTime(level * LEVEL, this.ctx.currentTime, tau / 2); if (!level) this.going = false; }

  // ---------------------------------------------------------------------- tempo
  // place(x, y) -> { pan, gain }: dove si sente ciò che accade in un punto del mondo
  frame(world, dt, place) {
    const c = this.ctx, t = c.currentTime, to = (p, v, tau) => p.setTargetAtTime(v, t, tau), S = this.score, { left, right, stir } = world.waves, on = world.flow > 0;
    S.listen(on ? stir : 0, dt);
    [left, right].forEach((v, i) => to(this.tape[i].delayTime, .025 + .016 * S.wave * Math.tanh(v / (.3 + .9 * S.slow)), .04));
    to(this.feed.gain, .4 + .34 * S.wave, .1);
    if (on !== this.going) { this.going = on; to(this.pads.gain, on ? 1 : 0, on ? .1 : .5); if (on) this.at = t + .04; }
    if (!on) return;
    const beat = 15 / bpm(world.flow);                      // durata di un sedicesimo
    if (beat !== this.beat) { this.beat = beat; for (const e of [this.eL, this.eR]) to(e.delayTime, Math.min(2.9, 3 * beat), .25); }
    if (this.at < t - .03) this.at = t + .02;               // dopo un intoppo si riparte da adesso, senza rincorrere
    for (; this.at < t + AHEAD; this.at += beat) {
      S.observe(world, place);
      for (const v of S.voices) if (v) {
        const s = this.strips[v.slot]; to(s.pan.pan, v.pan, .1); to(s.input.gain, 1.35 * v.gain, .1);
        to(s.clean.gain, 1 - .75 * v.dirt, .1); to(s.dirty.gain, v.dirt, .1); to(s.echo.gain, .18 + .3 * (1 - v.pull) + .3 * S.wave, .2);
      }
      const late = S.step % 2 ? SWING : 0;
      for (const h of S.next()) this._hit(h, this.at + beat * (late * (1 - h.at) + h.at));
    }
  }

  // ------------------------------------------------------------------------ voci
  _env(t, vol, atk, dur, hold = 0) {
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + atk);
    if (hold) g.gain.setValueAtTime(vol, t + atk + hold);
    g.gain.exponentialRampToValueAtTime(vol * .001, t + atk + hold + dur); return g;
  }
  // fa suonare le sorgenti da t a end; quando la prima finisce, la nota si stacca
  _run(list, last, t, end) {
    this.live++; list[0].onended = () => { this.live--; last.disconnect(); };
    for (const o of list) { o.start(t, ...(o.buffer ? [this.random() * .7] : [])); o.stop(end); }
  }
  _osc(type, f) { const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f; return o; }
  _filter(type, f, q = .7) { const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }
  _noise(dst, t, vol, dur, type, f, q, rate = 1) {
    const s = this.ctx.createBufferSource(), b = this._filter(type, f, q), g = this._env(t, vol, .001, dur); s.buffer = this.white; s.loop = true; s.playbackRate.value = rate;
    s.connect(b).connect(g).connect(dst); this._run([s], g, t, t + dur + .02); return g;
  }
  _pan(v) { const p = this.ctx.createStereoPanner(); p.pan.value = v; p.connect(this.fx); return p; }
  // operatori FM: la portante a f, il modulante a f * ratio con indice che cala
  _fm(dst, t, { f, ratio, index, vol, dur, atk = .002, cut, fall = .4, to = f }) {
    const c = this.ctx, o = this._osc('sine', f), m = this._osc('sine', f * ratio), d = c.createGain(), lp = this._filter('lowpass', cut, 1.5), g = this._env(t, vol, atk, dur), end = t + atk + dur + .02;
    d.gain.setValueAtTime(index * f * ratio, t); d.gain.exponentialRampToValueAtTime(index * f * ratio * .03 + .01, t + dur * fall);
    if (to !== f) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    lp.frequency.setValueAtTime(cut, t); lp.frequency.exponentialRampToValueAtTime(Math.max(180, f), t + dur);
    m.connect(d).connect(o.frequency); o.connect(lp).connect(g).connect(dst); this._run([o, m], g, t, end); return g;
  }

  _hit(h, t) {
    const must = h.k === 'kick' || h.k === 'snare' || h.k === 'pad' || h.k === 'bass'; if (this.live > LIVE && !must) return;
    this[`_${h.k}`](h, t, this.beat, h.rate || 1);
  }
  _kick({ v, heavy }, t) {
    // più pesante è chi domina, più la cassa è profonda e lunga
    const o = this._osc('sine', 60), dur = .2 + .45 * heavy, g = this._env(t, .95 * v, .001, dur, .03), f = 58 - 14 * heavy;
    o.frequency.setValueAtTime(330, t); o.frequency.exponentialRampToValueAtTime(f * 1.9, t + .022); o.frequency.exponentialRampToValueAtTime(f, t + .12);
    o.connect(g).connect(this.drums); this._run([o], g, t, t + dur + .06); this._noise(this.drums, t, .16 * v, .012, 'lowpass', 3500, .7);
    const d = this.duck.gain; d.cancelScheduledValues(t); d.setTargetAtTime(1 - (.4 + .25 * heavy) * v, t, .006); d.setTargetAtTime(1, t + .05, .09);
  }
  _snare({ v }, t, beat, rate) {
    const g = this._noise(this.drums, t, .95 * v, .07 + .11 * v, 'bandpass', 2100 * rate, .6, rate); g.connect(this.snap);
    this._noise(this.drums, t, .36 * v, .03, 'highpass', 5200, .7);
    const o = this._osc('triangle', 190 * rate), e = this._env(t, .4 * v, .001, .08); o.frequency.setValueAtTime(330 * rate, t); o.frequency.exponentialRampToValueAtTime(185 * rate, t + .03);
    o.connect(e).connect(this.drums); this._run([o], e, t, t + .11);
  }
  _hat({ v, open }, t, beat, rate) { this._noise(this.drums, t, .36 * v, open ? .2 : .022 + .02 * this.random(), 'highpass', 7200 + 1500 * this.random(), 1.2, rate); }
  _crash({ v }, t) { this._noise(this.fx, t, .3 * v, 2.2, 'highpass', 3000, .5); }
  _tick({ v, d, pan }, t) { this._fm(this._pan(pan), t, { f: degree(d), ratio: 1.47, index: 2.2, vol: .16 * v, dur: .03, cut: 9000 }); }
  _zap({ v, d, pan }, t) { const f = degree(d); this._fm(this._pan(pan), t, { f: f * 5, to: f, ratio: .5, index: 1.2, vol: .26 * v, dur: .16, cut: 5000 }); }

  _bass({ v, d, len, dirt, open }, t, beat) {
    const c = this.ctx, f = degree(d), dur = Math.max(.12, len * beat * .95), o = this._osc('sine', f), p = this._osc('sawtooth', f), lp = this._filter('lowpass', 200, 7), pre = c.createGain(), sh = c.createWaveShaper(), g = this._env(t, .5 * v, .006, dur * .5, dur * .5);
    // la piega d'onda dà le armoniche che anche una cassa piccola riproduce
    pre.gain.setValueAtTime(.62 + .3 * dirt, t); pre.gain.linearRampToValueAtTime(.3, t + dur); sh.curve = this.fold; p.detune.value = 6;
    lp.frequency.setValueAtTime(260 + 1500 * open, t); lp.frequency.exponentialRampToValueAtTime(150, t + dur);
    const saw = c.createGain(); saw.gain.value = .4; o.connect(pre).connect(sh).connect(g); p.connect(lp).connect(saw).connect(g); g.connect(this.low); this._run([o, p], g, t, t + dur + .03);
  }
  _pad({ v, d, slot, len, open, dark }, t, beat) {
    const c = this.ctx, dur = Math.min(16, len * beat), f = degree(d), lp = this._filter('lowpass', 300, 1.2), g = c.createGain(), pan = c.createStereoPanner(), top = dark ? 520 : 800 + 1300 * open;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.062 * v, t + dur * .3); g.gain.setValueAtTime(.062 * v, t + dur * .75); g.gain.linearRampToValueAtTime(0, t + dur * 1.2);
    lp.frequency.setValueAtTime(280, t); lp.frequency.exponentialRampToValueAtTime(top, t + dur * .5); lp.frequency.exponentialRampToValueAtTime(280, t + dur * 1.2);
    // intonazione incerta, come un nastro consumato
    const w = this._osc('sine', .6 + 1.5 * this.random()), depth = c.createGain(); depth.gain.value = 7; w.connect(depth); pan.pan.value = this.random() * 1.2 - .6;
    const o = [-7, 6].map(x => { const q = this._osc('sawtooth', f); q.detune.value = x; depth.connect(q.detune); q.connect(lp); return q; });
    lp.connect(g).connect(pan).connect(this.pads); this._run([...o, w], pan, t, t + dur * 1.2 + .05);
  }
  _note({ role, slot, v, d, len, mod, pull }, t, beat) {
    const f = degree(d), dst = this.strips[slot].input, dur = clamp(len * beat * 1.3, .05, .9);
    // il modulante è la nota di chi attrae, portata vicino a quella del corpo
    let m = degree(mod) / f; while (m < .5) m *= 2; while (m > 4) m /= 2;
    if (role === 'ice') {
      // granelli di vetro: una manciata di note brevissime attorno alla prima
      for (let q = 0, n = 2 + ((this.random() * 3) | 0); q < n; q++) this._fm(dst, t + q * .022 * (1 + this.random()), { f: degree(d + (q ? [0, 5, 2, 3][(this.random() * 4) | 0] : 0)), ratio: 3.5, index: .35 + .5 * pull, vol: .15 * v * .75 ** q, dur: .05 + .16 * this.random(), cut: 9000 });
    } else if (role === 'rock') this._fm(dst, t, { f, ratio: 1.47 + m * .3, index: .7 + 1.4 * pull, vol: .22 * v, dur: .04 + .05 * dur, cut: 7000 });
    else if (role === 'star') this._fm(dst, t, { f, ratio: 2, index: .3 + .9 * pull, vol: .19 * v, dur: dur * 1.8, atk: .012, cut: 2600 });
    else if (role === 'hole') this._fm(dst, t, { f, ratio: m, index: 1 + 2.5 * pull, vol: .26 * v, dur: dur * 1.2, atk: .008, cut: 1500, fall: .9 });
    else this._fm(dst, t, { f, ratio: m, index: .25 + 1.9 * pull ** 1.5, vol: .24 * v, dur, cut: 1200 + 4200 * pull * v });
  }

  // ------------------------------------------------- eventi e azioni del giocatore
  event(e, { pan, gain }) {
    const t = this.ctx.currentTime + .005, S = this.score;
    if (e.type === 'spark') S.spark(e.s, pan, gain);
    else if (e.type === 'accrete') S.accrete(e.n, pan);
    else if (e.type === 'explosion') { const k = clamp(e.R / 110, .3, 1.8) * Math.sqrt(e.power); this._drop(t, .6 * Math.min(1, .4 + .5 * k) * gain, .6 + .9 * k, pan); if (k > .5) S.stop(k > 1.1 ? 16 : 8); }
    else if (e.type === 'merge') { this._drop(t, .8 * gain, 3, pan); S.stop(24); }
    else if (e.type === 'impact') {
      const k = clamp(e.R / 80, .15, 1.6), v = clamp((e.v - 12) / 150, 0, 1) ** .7 * Math.min(1, .25 + .75 * k) * gain; if (v < .08 || this.live > LIVE) return;
      if (k > .3) this._drop(t, .5 * v, .25 + .5 * k * v, pan); else this._snare({ v: .6 * v }, t, this.beat, 1.7);
    } else if (e.type === 'slice') this._fm(this._pan(pan), t, { f: 880, to: 55, ratio: 1.5, index: 3, vol: .3, dur: .45, cut: 6000, fall: 1 });
  }
  // caduta: un tono che precipita dentro il ripiegatore, con uno strappo di rumore
  _drop(t, vol, dur, pan) {
    const o = this._osc('sine', 60), g = this._env(t, vol, .002, dur), pre = this.ctx.createGain(), sh = this.ctx.createWaveShaper(); sh.curve = this.fold;
    o.frequency.setValueAtTime(520, t); o.frequency.exponentialRampToValueAtTime(70, t + .12 + .1 * dur); o.frequency.exponentialRampToValueAtTime(34, t + dur); pre.gain.setValueAtTime(.8, t); pre.gain.linearRampToValueAtTime(.3, t + dur);
    o.connect(pre).connect(sh).connect(g).connect(this._pan(pan * .5)); this._run([o], g, t, t + dur + .03); this._noise(this._pan(pan), t, .5 * vol, .1 + .35 * dur, 'lowpass', 2600, .8);
  }
  // una massa nuova è un accordo che si apre in arpeggio, una tolta lo richiude
  create(m, { pan, gain }) { this._chord(m, pan, gain, [0, 2, 5, 7]); }
  remove(m, { pan, gain }) { this._chord(m, pan, gain, [7, 5, 2, 0]); }
  _chord(m, pan, gain, steps) {
    const d = clamp(Math.round(12 - 2.6 * Math.log10(m / 1e6)), 5, 17) + this.score.root, t = this.ctx.currentTime + .005, dst = this._pan(pan);
    steps.forEach((k, i) => this._fm(dst, t + i * this.beat / 2, { f: degree(d + k), ratio: 2, index: 1.2, vol: .2 * gain, dur: .5, cut: 4200 }));
  }
}
