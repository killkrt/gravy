// Sintesi granulare della modalità IDM. Cinque materie sonore di tre secondi, chiuse ad anello, da cui si pescano granelli brevissimi:
//  pianeta = ancia che passa da una vocale all'altra, stella = coro e fiato, ghiaccio = vetro, roccia = metallo raschiato, buco nero = gola
// Una nuvola è una nota fatta di granelli. Le sue qualità non sono fisse: le si chiedono di nuovo a ogni granello, e a rispondere è il corpo (traits in score.js).
const SR = 22050, LONG = 3, BASE = 110;  // campionamento, durata e nota delle materie
const TAU = 2 * Math.PI;
const bump = (x, w) => Math.exp(-((x / w) ** 2)), turn = u => .5 - .5 * Math.cos(TAU * u);

// parti: rapporti con la nota; amp(k, u): quanto suona la parte k nel punto u dell'anello, da 0 a 1; grit(u): rumore
const recipes = R => {
  const dice = Array.from({ length: 24 }, () => R());
  const range = (n, f = k => k + 1) => Array.from({ length: n }, (_, k) => f(k)), sway = (k, u, n = 3) => .5 + .5 * Math.sin(TAU * ((1 + (k % n)) * u + dice[k % 24]));
  return {
    planet: { parts: range(15), amp: (k, u) => (k + 1) ** -.6 * (.1 + bump(k + 1 - 2 - 6 * turn(u), 1.7) + .5 * bump(k + 1 - 9 + 4 * turn(2 * u), 1.3)) },
    star: { parts: [1, 1.004, 2, 2.006, 3, 3.007, 4, 5, 6, 8], amp: (k, u) => (1 + k / 2) ** -.9 * (.25 + .75 * sway(k, u)), grit: u => .25 * turn(3 * u) },
    ice: { parts: [1, 2.76, 5.4, 8.93, 3.98, 6.7], amp: (k, u) => (1 + k) ** -.7 * sway(k, u, 4) ** 2 },
    rock: { parts: [1, 1.47, 2.09, 2.56, 3.42, 4.3, 5.7], amp: (k, u) => (1 + k) ** -.45 * sway(k, u, 7) ** 3, grit: u => 1.1 * turn(5 * u) ** 3 },
    hole: { parts: range(18, k => (k + 1) / 2), amp: (k, u) => (k + 1) ** -.35 * (.12 + bump((k + 1) / 2 - 2 - 5 * turn(2 * u), 1) + .7 * bump((k + 1) / 2 - 7 + 3 * turn(3 * u), .8)), grit: u => .3 * turn(4 * u) },
  };
};

function weave(c, R, { parts, amp, grit }) {
  const n = SR * LONG, d = new Float32Array(n), B = 105;
  parts.forEach((r, k) => {
    // un numero intero di cicli: l'anello si chiude senza schiocchi
    const w = TAU * Math.round(BASE * r * LONG) / n, ph = R() * TAU; let a = amp(k, 0);
    for (let i = 0; i < n; i += B) { const b = amp(k, ((i + B) % n) / n); for (let j = 0; j < B; j++) d[i + j] += (a + (b - a) * j / B) * Math.sin(w * (i + j) + ph); a = b; }
  });
  if (grit) { const w = Float32Array.from(d, () => R() * 2 - 1); for (let k = 0, l = 0; k < 2 * n; k++) { l += (w[k % n] - l) * .2; if (k >= n) d[k - n] += 2.5 * l * grit((k - n) / n); } }
  let e = 0; for (const v of d) e += v * v; e = .25 / Math.sqrt(e / n);
  const make = f => { const b = c.createBuffer(1, n, SR), q = b.getChannelData(0); for (let i = 0; i < n; i++) q[i] = e * d[f(i)]; return b; };
  return [make(i => i), make(i => n - 1 - i)];          // diritta e al contrario
}

export class Grains {
  constructor(ctx, random, most = 90) {
    this.ctx = ctx; this.random = random; this.most = most; this.live = 0; this.clouds = [];
    this.stuff = Object.fromEntries(Object.entries(recipes(random)).map(([k, r]) => [k, weave(ctx, random, r)]));
  }
  // nuvola: { dst: [sinistra, destra], from, atk, hold, rel, vol, tone() -> Hz, ask() -> qualità del momento, slide: semitoni percorsi in tutta la durata }
  // con hold infinito resta finché off non la spegne
  add(cloud) { cloud.next = cloud.from; this.clouds.push(cloud); return cloud; }

  // semina i granelli che cadono prima di `until`; thin sfoltisce le nuvole quando sono troppe, ma non quelle libere (free), cioè gli eventi.
  // Con only suonano soltanto le libere
  sow(until, thin = 1, only = false) {
    const now = this.ctx.currentTime, R = this.random;
    this.clouds = this.clouds.filter(q => {
      const end = q.from + q.atk + q.hold + q.rel; if (q.off) return false; if (only && !q.free) return now < end;
      if (q.next < now) q.next = now + .005;            // dopo un intoppo non si rincorre
      while (q.next < until && q.next < end) {
        const a = q.ask(), t = q.next, x = t - q.from, env = Math.min(1, x / q.atk + .05) * Math.min(1, (end - t) / q.rel), density = Math.max(2, a.density * (q.free ? 1 : thin));
        q.next += (.6 + .8 * R()) / density;
        const vol = q.vol * env * env * (a.level ?? 1) / Math.sqrt(Math.max(1, density * a.size * .6));
        if (vol > .0008 && this.live < this.most * (q.free ? 1.4 : 1)) this._grain(q, a, t, vol, q.slide ? q.slide * x / (end - q.from) : 0);
      }
      return q.next < end;
    });
  }
  _grain(q, a, t, vol, slide) {
    const c = this.ctx, R = this.random, s = c.createBufferSource(), g = c.createGain(), size = a.size * (.8 + .4 * R()), [ahead, back] = this.stuff[a.stuff()];
    const pos = (((a.pos + (R() - .5) * a.spray) % 1) + 1) % 1, cents = a.bend + (R() - .5) * 2 * a.wobble + 100 * slide;
    s.buffer = a.back ? back : ahead; s.loop = true; s.playbackRate.value = q.tone(a) / BASE * 2 ** (cents / 1200);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + size * .4); g.gain.linearRampToValueAtTime(vol * .8, t + size * .6); g.gain.linearRampToValueAtTime(0, t + size);
    s.connect(g).connect(q.dst[R() < .5 ? 0 : 1]); this.live++; s.onended = () => { this.live--; g.disconnect(); };
    s.start(t, (a.back ? 1 - pos : pos) * LONG * .999); s.stop(t + size + .005);
  }
}
