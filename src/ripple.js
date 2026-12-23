// Le onde gravitazionali nel sottofondo. Due "orecchie", a sinistra e a destra dello schermo, seguono il campo delle onde:
//  - lo spazio che si stira stira anche il suono: un ritardo variabile piega l'intonazione di tutto il sottofondo
//  - l'onda risveglia un basso frattale: due note gravi ripiegate da una curva di Weierstrass, cioè la stessa piega ripetuta
//    a scale sempre più fini. L'onda sposta il punto della curva in cui si legge, e il timbro muta di continuo
//  - anche filtri e volume leggono una curva frattale: ogni onda lenta contiene fremiti sempre più rapidi, simili a lei
// Il basso è fatto soprattutto di armoniche fra 200 e 1500 Hz: le casse di un telefono non danno i 55 Hz, ma l'orecchio li ricostruisce.
const weierstrass = (a, octaves, phase = 0) => {
  const n = 4096, d = new Float32Array(n + 1); let peak = 0;
  for (let i = 0; i <= n; i++) { const x = i / n * 2 - 1; for (let k = 0; k < octaves; k++) d[i] += a ** k * Math.sin(2 ** k * Math.PI * x + phase * k); peak = Math.max(peak, Math.abs(d[i])); }
  return d.map(v => v / peak);
};

const LOUD = 1.3;                       // volume del basso rispetto al sottofondo

export class Ripple {
  // input riceve il sottofondo, output lo restituisce perturbato; send è il riverbero comune
  constructor(ctx, send) {
    const c = this.ctx = ctx, gain = v => { const g = c.createGain(); g.gain.value = v; return g; };
    const filt = (type, f, q) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const control = () => { const s = c.createConstantSource(); s.offset.value = 0; s.start(); return s; };
    const shape = curve => { const w = c.createWaveShaper(); w.curve = curve; return w; };
    const mod = (from, depth, param) => from.connect(gain(depth)).connect(param);
    this.slow = .06; this.env = 0;
    this.force = control(); this.ears = [control(), control()];

    this.input = gain(1); this.output = gain(1);
    const split = c.createChannelSplitter(2), merge = c.createChannelMerger(2), duck = gain(1);
    this.input.channelCount = 2; this.input.channelCountMode = 'explicit';
    this.input.connect(split); merge.connect(duck).connect(this.output); mod(this.force, -.45, duck.gain);   // il fondo cede il passo al basso

    const fold = weierstrass(.6, 5), soft = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 2));
    this.ears.forEach((ear, side) => {
      const flutter = ear.connect(shape(weierstrass(.68, 6, side ? 1.3 : .6)));
      const delay = c.createDelay(.2); delay.delayTime.value = .05; mod(ear, .017, delay.delayTime);
      split.connect(delay, side); delay.connect(merge, 0, side);

      const drive = gain(.1), bend = gain(150); ear.connect(bend); mod(this.force, .42, drive.gain);
      [[55, 1], [82.41, .45]].forEach(([f, v]) => {
        const o = c.createOscillator(); o.frequency.value = f; o.detune.value = side ? 5 : -5; bend.connect(o.detune); o.connect(gain(v)).connect(drive); o.start();
      });
      const folder = shape(fold); drive.connect(folder); mod(ear, .3, folder); mod(flutter, .07, folder);

      // il filtro si apre con la forza dell'onda e freme; due formanti che si incrociano danno il carattere di una voce
      const low = filt('lowpass', 330, 5), mix = gain(1), vca = gain(0), pulse = gain(.62), out = c.createStereoPanner(); out.pan.value = side ? .6 : -.6;
      mod(this.force, 1900, low.detune); mod(flutter, 1000, low.detune);
      folder.connect(filt('highpass', 42, .7)).connect(low); low.connect(gain(.5)).connect(mix);
      [[430, 800, 1.5], [1050, -750, 1.3]].forEach(([f, swing, v]) => { const b = filt('bandpass', f, 4); mod(ear, swing, b.detune); mod(flutter, 260, b.detune); low.connect(b).connect(gain(v)).connect(mix); });
      mod(this.force, 1, vca.gain); mod(flutter, .38, pulse.gain);
      mix.connect(vca).connect(pulse).connect(shape(soft)).connect(gain(LOUD)).connect(out);
      out.connect(this.output); out.connect(gain(.35)).connect(send);
    });
  }

  // a ogni fotogramma. left, right: oscillazione alle due orecchie; stir: quanto è increspato lo spazio in vista; flow: 0 in pausa
  frame({ left, right, stir }, flow, dt) {
    const t = this.ctx.currentTime, x = stir * flow, ref = .1 + .9 * this.slow, aim = x ** 3 / (x ** 3 + ref ** 3);
    this.slow += (x - this.slow) * Math.min(1, dt / 14);      // assuefazione: un'onda continua si ritira, una nuova risalta
    this.env += (aim - this.env) * (1 - Math.exp(-dt / (aim > this.env ? .05 : .7)));
    this.force.offset.setTargetAtTime(this.env, t, .03);
    [left, right].forEach((v, i) => this.ears[i].offset.setTargetAtTime(Math.tanh(v / (.3 + .9 * this.slow)), t, .03));
  }
}
