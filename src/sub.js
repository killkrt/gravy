// La corsia dei sub-bass della modalità IDM, fra 28 e 62 Hz: per cuffie e subwoofer. Da un telefono non si sentono, e lì bastano le armoniche delle altre voci.
//  - fondo: la fondamentale dell'accordo, sempre accesa, che pulsa di più quanto più pesa chi domina
//  - affondo: il peso dei versi delle onde, delle esplosioni e degli scontri. Mentre suona, il fondo tace
// Una sola sinusoide alla volta, mono, senza distorsione né compressore né eco: così i bassi non si sfasano fra loro e non sporcano il resto.
export class Sub {
  constructor(ctx, out) {
    const c = this.ctx = ctx, gain = v => { const g = c.createGain(); g.gain.value = v; return g; }, osc = f => { const o = c.createOscillator(); o.frequency.value = f; o.start(); return o; };
    const bus = gain(1), hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 20; bus.connect(hp).connect(out);
    this.floor = osc(55); this.pulse = gain(.8); this.level = gain(0); this.duck = gain(1); this.beat = osc(1); this.depth = gain(.1); this.strength = 0; this.up = 0;
    this.beat.connect(this.depth).connect(this.pulse.gain); this.floor.connect(this.pulse).connect(this.level).connect(this.duck).connect(bus);
    this.dive = osc(55); this.vca = gain(0); this.dive.connect(this.vca).connect(bus); this.until = 0; this.force = 0;
  }
  // nuova nota del fondo; heavy: peso di chi domina, da 0 a 1; bar: secondi fra due pulsazioni
  note(t, f, heavy, bar) {
    this.floor.frequency.setTargetAtTime(f, t, .25); this.beat.frequency.setTargetAtTime(1 / bar, t, .1); this.depth.gain.setTargetAtTime(.08 + .2 * heavy, t, .3);
    this.strength = .22 + .13 * heavy;
  }
  // accende o spegne il fondo
  run(on, tau = .5) { const v = on ? this.strength : 0; if (v !== this.up) { this.up = v; this.level.gain.setTargetAtTime(v, this.ctx.currentTime, tau); } }
  // la frequenza scivola da `from` a `to` in `glide` secondi. Finché dura un colpo, versi (soft) e colpi più deboli non lo interrompono
  hit(t, { from, to, glide, v, dur, atk = .012, soft = false }) {
    if (t < this.until && (soft || v < this.force)) return; if (!soft) { this.until = t + dur * .8; this.force = v; }
    const f = this.dive.frequency, g = this.vca.gain, d = this.duck.gain, end = t + dur * .7; for (const p of [f, g, d]) p.cancelScheduledValues(t);
    f.setValueAtTime(from, t); f.exponentialRampToValueAtTime(to, t + glide);
    g.setTargetAtTime(v, t, atk); if (!soft) g.setTargetAtTime(v * .15, t + .1 + dur * .08, dur * .3); g.setTargetAtTime(0, end, dur * .1); d.setTargetAtTime(.05, t, .02); d.setTargetAtTime(1, end + dur * .1, .35);
  }
  hush(tau = .15) { const t = this.ctx.currentTime; this.run(false, tau); this.vca.gain.cancelScheduledValues(t); this.vca.gain.setTargetAtTime(0, t, tau); this.duck.gain.cancelScheduledValues(t); this.duck.gain.setTargetAtTime(1, t, tau); this.until = 0; }
}
