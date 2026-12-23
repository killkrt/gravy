// La partitura IDM: su ogni scenario, colpi validi e intonati; poi tempo, balbettii, interruzioni e cambio di scena.
import { Sim, rng } from '../src/physics.js';
import { SCENES, loadScene } from '../src/scenes.js';
import { Score, euclid, bpm } from '../src/score.js';
let fail = 0;
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fail++; };
const place = () => ({ pan: 0, gain: 1 }), KINDS = new Set(['kick', 'snare', 'hat', 'crash', 'tick', 'zap', 'bass', 'pad', 'note']);
const play = (score, sim, steps, stir = 0, each) => { const all = []; for (let i = 0; i < steps; i++) { score.listen(stir, .16); score.observe(sim, place); const h = score.next(); each?.(h, i); all.push(h); } return all; };
const scene = key => { const s = new Sim(); s.random = rng(42); loadScene(s, key); return s; };

ok([...Array(16).keys()].filter(i => euclid(4, 16, i)).join() === '0,4,8,12' && [...Array(8).keys()].filter(i => euclid(3, 8, i - 80)).length === 3, 'colpi distribuiti in modo uniforme');
ok(bpm(1) === 92 && bpm(4) === 184 && bpm(1 / 16) === 23, 'il tempo segue la velocità della simulazione');

for (const key in SCENES) {
  const sim = scene(key), score = new Score(rng(3)), bad = []; let top = 0, notes = 0, voices = new Set();
  for (let bar = 0; bar < 12; bar++) {
    for (let i = 0; i < 20; i++) sim.step();
    sim.events.length = 0;
    play(score, sim, 16, bar % 3 / 3, hits => {
      top = Math.max(top, hits.length);
      for (const h of hits) {
        if (!KINDS.has(h.k) || !(h.at >= 0 && h.at < 1) || !(h.v > 0 && h.v <= 1.2) || ('d' in h && h.d !== undefined && !Number.isInteger(h.d)) || (h.k === 'note' && !(h.pull >= 0 && h.pull <= 1 && h.d <= 32 && h.d > -5))) bad.push(h);
        if (h.k === 'note') { notes++; voices.add(h.slot); }
      }
    });
  }
  const empty = ![...sim.all()].length;
  ok(!bad.length && top <= 40 && (key === 'vuoto' ? !top : empty || notes > 60), `${key}: ${notes} note da ${voices.size} voci, al più ${top} colpi in un passo${bad.length ? ' ' + JSON.stringify(bad[0]) : ''}`);
}

{
  const sim = scene('sistema'), a = play(new Score(rng(5)), sim, 128), b = play(new Score(rng(5)), sim, 128);
  ok(JSON.stringify(a) === JSON.stringify(b), 'a parità di seme, stesso brano');
  let calm = 0, rough = 0; const s1 = new Score(rng(5)), s2 = new Score(rng(5));
  play(s1, sim, 400, 0, () => { calm += !!s1.loop; }); play(s2, sim, 400, 0, (_, i) => { s2.listen(i % 60 < 20 ? 3 : 0, .16); rough += !!s2.loop; });
  ok(!calm && rough > 20, `balbettii solo con le onde (${calm} e ${rough} passi)`);
  const s = new Score(rng(5)); play(s, sim, 32); s.stop(16);
  const hush = play(s, sim, 16).flat(), back = play(s, sim, 1).flat();
  ok(!hush.some(h => h.k === 'kick') && hush.some(h => h.k === 'snare') && back.some(h => h.k === 'kick') && back.some(h => h.k === 'crash'), 'dopo una fusione la cassa tace, poi rientra con una rullata');
  play(s, scene('otto'), 1); ok(s.step === 1 && s.voices.filter(Boolean).length === 3, 'scena nuova, brano nuovo');
}
process.exit(fail ? 1 : 0);
