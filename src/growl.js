// La gola: il basso con cui le onde gravitazionali parlano nella modalità IDM. Un solo suono continuo, che le onde aprono e deformano.
//  - tre denti di sega scordati, modulati in frequenza da un'ottava sotto, saturati e ripiegati: il ringhio
//  - a sinistra e a destra due formanti, come una bocca che cambia vocale. A muoverle è il campo delle onde ai due lati dello schermo
//  - una lingua che vibra fra 14 e 34 volte al secondo e un tremito irregolare: ciò che lo fa sembrare vivo
//  - sotto, una sinusoide pulita per chi ha casse grandi. Sul telefono restano le armoniche fra 250 e 2000 Hz, da cui l'orecchio ricostruisce il basso
const VOWELS = { u: [320, 720], o: [460, 860], a: [760, 1180], e: [520, 1750], i: [310, 2150] };
// bocca: vocali attraversate; fm: profondità del ringhio, in Hz, all'inizio e alla fine; roll: vibrazione della lingua; from: da quanti cents parte l'intonazione
const MOUTHS = [
  { say: ['u', 'a', 'o'], fm: [40, 160], roll: 0, from: 0 },       // uào
  { say: ['o', 'e', 'u'], fm: [190, 60], roll: 27, from: -300 },   // ringhio che sale
  { say: ['a', 'u', 'u'], fm: [110, 20], roll: 0, from: 500 },     // affondo
  { say: ['i', 'o', 'a'], fm: [70, 230], roll: 34, from: 0 },      // raschio
  { say: ['u', 'o', 'e'], fm: [20, 130], roll: 14, from: -100 },   // risveglio
];
export const MOODS = MOUTHS.length;

export class Growl {
  constructor(ctx, noise, out) {
    const c = this.ctx = ctx, gain = v => { const g = c.createGain(); g.gain.value = v; return g; };
    const filt = (type, f, q) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const shape = f => { const w = c.createWaveShaper(); w.curve = Float32Array.from({ length: 2049 }, (_, i) => f(i / 1024 - 1)); w.oversample = '2x'; return w; };
    const osc = (type, f, detune = 0) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = detune; this.pitch.connect(o.detune); o.start(); return o; };
    const control = () => { const s = c.createConstantSource(); s.offset.value = 0; s.start(); return s; }, mod = (from, k, to) => from.connect(gain(k)).connect(to);
    this.pitch = control(); this.ears = [control(), control()];

    const src = gain(.34), fm = this.fm = gain(0); osc('sine', 55).connect(fm);
    for (const [f, cents, v] of [[110, -11, 1], [110, 10, 1], [220, 4, .55]]) { const o = osc('sawtooth', f, cents); fm.connect(o.frequency); o.connect(gain(v)).connect(src); }
    this.drive = gain(1.5); const bite = shape(x => Math.tanh(3 * x)); src.connect(this.drive).connect(bite);

    // tremito: rumore bruno letto venti volte più piano
    const shake = c.createBufferSource(); shake.buffer = noise; shake.loop = true; shake.playbackRate.value = .05; shake.start(); mod(shake, 110, this.pitch.offset);
    this.vca = gain(0); this.tongue = gain(1); this.lick = c.createOscillator(); this.lick.frequency.value = 27; this.lickBy = gain(0); this.lick.connect(this.lickBy).connect(this.tongue.gain); this.lick.start();
    this.sides = this.ears.map((ear, side) => {
      const s = side ? -1 : 1, notch = filt('notch', 640, 1.2), low = filt('lowpass', 300, 3), fold = shape(x => Math.sin(x * Math.PI * 1.35)), mix = gain(1), pan = c.createStereoPanner(); pan.pan.value = -.5 * s;
      const f1 = filt('bandpass', 320, 3.5), f2 = filt('bandpass', 720, 5);
      bite.connect(notch).connect(low).connect(gain(.8)).connect(fold); fold.connect(gain(.3)).connect(mix); fold.connect(f1).connect(gain(1.7)).connect(mix); fold.connect(f2).connect(gain(1.9)).connect(mix);
      mod(ear, 1500, notch.detune); mod(ear, 900, low.detune); mod(ear, 420, f1.detune); mod(ear, -620, f2.detune);
      mod(shake, 700 * s, f1.detune); mod(shake, 900, f2.detune); mod(ear, 45, this.pitch.offset);
      mix.connect(shape(x => Math.tanh(1.8 * x))).connect(pan).connect(this.tongue); return { low, f1, f2 };
    });
    this.tongue.connect(filt('highpass', 95, .7)).connect(filt('lowpass', 3600, .5)).connect(this.vca);
    osc('sine', 55).connect(shape(x => Math.tanh(1.5 * x))).connect(gain(.5)).connect(this.vca); this.vca.connect(out);
  }

  // left, right: campo ai due lati, già ridotto fra -1 e 1
  hear(left, right) { const t = this.ctx.currentTime; [left, right].forEach((v, i) => this.ears[i].offset.setTargetAtTime(v, t, .04)); }
  hush(tau = .15) { const t = this.ctx.currentTime; this.vca.gain.cancelScheduledValues(t); this.vca.gain.setTargetAtTime(0, t, tau); }

  // f: nota; dur: secondi; v: forza; mood: quale bocca; power: quanto è forte l'onda, da 0 a 1
  say(t, { f, dur, v, mood, power }) {
    const M = MOUTHS[mood], go = (p, a, at, tau) => p.setTargetAtTime(a, at, tau), clear = p => p.cancelScheduledValues(t), mid = t + dur * .4, late = t + dur * .75, cents = 1200 * Math.log2(f / 55);
    for (const p of [this.pitch.offset, this.fm.gain, this.vca.gain, this.drive.gain, this.lickBy.gain, this.tongue.gain]) clear(p);
    if (M.from) go(this.pitch.offset, cents + M.from, t, .008); go(this.pitch.offset, cents, t + (M.from ? .04 : 0), M.from ? .02 + dur * .12 : .03);
    go(this.fm.gain, M.fm[0] * (.5 + .8 * power), t, .02); go(this.fm.gain, M.fm[1] * (.5 + .8 * power), t + .05, dur * .35);
    go(this.drive.gain, 1 + 2.2 * power, t, .05);
    const roll = M.roll ? .38 : 0; if (M.roll) this.lick.frequency.setTargetAtTime(M.roll, t, .03); go(this.lickBy.gain, roll, t, .04); go(this.tongue.gain, 1 - roll * .6, t, .04);
    this.sides.forEach(({ low, f1, f2 }, side) => {
      for (const p of [low.frequency, f1.frequency, f2.frequency]) clear(p);
      go(low.frequency, 500 + 700 * power, t, .03); go(low.frequency, 1100 + 2000 * power, t + .04, dur * .18); go(low.frequency, 380, late, dur * .15);
      // la bocca di destra arriva un attimo dopo: il suono si allarga
      M.say.forEach((k, i) => { const at = [t, mid, late][i] + side * .02; go(f1.frequency, VOWELS[k][0], at, i ? dur * .12 : .015); go(f2.frequency, VOWELS[k][1], at, i ? dur * .12 : .015); });
    });
    go(this.vca.gain, v, t, .022); go(this.vca.gain, 0, t + dur * .82, .05 + dur * .07);
  }
}
