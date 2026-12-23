// La partitura IDM: su ogni scenario, note valide e niente batteria; poi tempo, gola delle onde, interruzioni, cambio di scena e granelli dei corpi.
import { Sim, rng } from '../src/physics.js';
import { SCENES, loadScene } from '../src/scenes.js';
import { Score, euclid, bpm, abyss, traits, stuffOf } from '../src/score.js';
let fail = 0;
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fail++; };
const place = () => ({ pan: 0, gain: 1 }), KINDS = new Set(['bass', 'pad', 'note', 'tide', 'dust', 'sink', 'growl']);
const play = (score, sim, steps, stir = 0, each) => { const all = []; for (let i = 0; i < steps; i++) { score.listen(stir, .16); score.observe(sim, place); const h = score.next(); each?.(h, i); all.push(h); } return all; };
const scene = key => { const s = new Sim(); s.random = rng(42); loadScene(s, key); return s; };

ok([...Array(16).keys()].filter(i => euclid(4, 16, i)).join() === '0,4,8,12' && [...Array(8).keys()].filter(i => euclid(3, 8, i - 80)).length === 3, 'note distribuite in modo uniforme');
ok(bpm(1) === 66 && bpm(4) === 132 && bpm(1 / 16) === 16.5, 'il tempo segue la velocità della simulazione');
ok(Array.from({ length: 30 }, (_, i) => abyss(i - 6)).every(f => f >= 31 && f <= 62) && abyss(0) === 55 && abyss(5) === 55, 'i sub restano nella loro ottava');

for (const key in SCENES) {
  const sim = scene(key), score = new Score(rng(3)), bad = []; let top = 0, notes = 0, voices = new Set();
  for (let bar = 0; bar < 12; bar++) {
    for (let i = 0; i < 20; i++) sim.step();
    sim.events.length = 0;
    play(score, sim, 16, bar % 3 / 3, hits => {
      top = Math.max(top, hits.length);
      for (const h of hits) {
        if (!KINDS.has(h.k) || !(h.at >= 0 && h.at < 1) || !(h.v > 0 && h.v <= 1.2) || !Number.isInteger(h.d) || (h.len !== undefined && !(h.len > 0)) || (h.k === 'note' && !(h.pull >= 0 && h.pull <= 1 && h.d <= 19 && h.d >= -1))) bad.push(h);
        if (h.k === 'note') { notes++; voices.add(h.slot); }
      }
    });
  }
  const empty = ![...sim.all()].length;
  ok(!bad.length && top <= 40 && (key === 'vuoto' ? !top : empty || notes > 12), `${key}: ${notes} note da ${voices.size} voci, al più ${top} suoni in un passo${bad.length ? ' ' + JSON.stringify(bad[0]) : ''}`);
}

{
  const sim = scene('sistema'), a = play(new Score(rng(5)), sim, 128), b = play(new Score(rng(5)), sim, 128);
  ok(JSON.stringify(a) === JSON.stringify(b), 'a parità di seme, stesso brano');
  const calm = play(new Score(rng(5)), sim, 400).flat().filter(h => h.k === 'growl').length, s2 = new Score(rng(5)), said = [];
  play(s2, sim, 400, 0, (hits, i) => { for (const h of hits) if (h.k === 'growl') said.push([i, h.len]); s2.listen(i % 60 < 30 ? 1 : 0, .16, Math.sin(i / 4)); });
  ok(!calm && said.length > 10 && said.every(([i, n], k) => !k || i > said[k - 1][0] + said[k - 1][1]), `la gola parla solo con le onde e riprende fiato (${calm} e ${said.length} versi)`);
  const s = new Score(rng(5)); play(s, sim, 32); s.stop(16);
  const hush = play(s, sim, 16).flat(), back = play(s, sim, 16).flat();
  ok(!hush.some(h => h.k === 'note') && hush.filter(h => h.k === 'tide').length === 1 && hush.some(h => h.k === 'bass') && back.some(h => h.k === 'note'), 'dopo una fusione le frasi tacciono sotto una marea, poi rientrano');
  play(s, scene('otto'), 1); ok(s.step === 1 && s.voices.filter(Boolean).length === 3, 'scena nuova, brano nuovo');
}
{
  // urti piccoli: i primi in primo piano, poi ci si abitua; uno più forte riemerge, e la quiete azzera tutto
  const s = new Score(rng(5)), first = s.knock(.6); let last = 1; for (let i = 0; i < 60; i++) { s.listen(0, .25); last = s.knock(.6); }
  const strong = s.knock(1); ok(first > .95 && last < .15 && strong > 1.8 * last && s.worn > .5, `agli urti che continuano ci si abitua (${first.toFixed(2)} -> ${last.toFixed(2)}, uno forte ${strong.toFixed(2)})`);
  for (let i = 0; i < 48; i++) s.listen(0, .25); ok(!s.worn && s.knock(.6) > .85, 'dopo una pausa gli urti tornano in primo piano');
}
{
  // un corpo attorno a un altro: ogni proprietà muove la sua parte del suono
  const sun = { m: 1e8, x: 0, y: 0, vx: 0, vy: 0, R: 120, count: 900, star: 900, ice: 0, heat: 1, spin: 0 }, rock = { m: 1e6, x: 500, y: 0, vx: 0, vy: 90, R: 40, count: 200, star: 0, ice: 0, heat: .1, spin: .3 };
  const ask = (b, pull = .4) => traits({ b: { ...rock, ...b }, by: { b: sun }, pull, scan: 0, role: 'planet' }, sun), q = ask({});
  ok(ask({}, .9).density > q.density && ask({ R: 100 }).size > q.size && ask({ x: 0, y: 500 }).pos !== q.pos && ask({ vy: 200 }).bright > q.bright && ask({ heat: .9 }).spray > q.spray && ask({ heat: .9 }).wobble > q.wobble, 'attrazione, raggio, orbita, velocità e calore cambiano i granelli');
  ok(ask({ vx: 80 }).back && ask({ vx: 80 }).bend < 0 && !ask({ vx: -80 }).back && ask({ vx: -80 }).bend > 0, 'chi si allontana scende e suona al contrario, chi si avvicina sale');
  ok(stuffOf({ ...rock, ice: 100 }, .3) === 'ice' && stuffOf({ ...rock, ice: 100 }, .7) === 'planet' && stuffOf(sun, .5) === 'star' && stuffOf({ hole: true }, .5) === 'hole', 'la composizione sceglie la materia dei granelli');
}
process.exit(fail ? 1 : 0);
