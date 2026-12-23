import { Sim, DT, WORLD, STAR, DUST, clamp, rng } from './physics.js';
import { TYPES, SCENES, spawn, loadScene, radiusOf, massOf } from './scenes.js';
import { SPRAY, Stroke, rings } from './spray.js';
import { Renderer } from './renderer.js';
import { Sound } from './audio.js';
import { tr, lang, locale, localize, setLang } from './i18n.js';

const $ = id => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const VEL = 0.75;                       // lunghezza della freccia: unità di mondo per u/s
const fmt = (v, d = 1) => v.toLocaleString(locale(), { maximumFractionDigits: d });
const nice = v => fmt(v, v < 1 ? 2 : v < 10 ? 1 : 0);

// la lingua scelta l'ultima volta, altrimenti quella del browser: italiano se è italiano, inglese per tutti gli altri
const LANG_KEY = 'gravy-lingua';
let first = null;
try { first = localStorage.getItem(LANG_KEY); } catch { /* memoria del browser non disponibile */ }
localize(document.documentElement);
setLang(first === 'it' || first === 'en' ? first : /^it\b/i.test(navigator.language) ? 'it' : 'en');

const sim = new Sim(16000);
const over = $('over'), ctx = over.getContext('2d');
let R;
try { R = new Renderer($('gl'), sim.max); } catch (e) { console.error(e); $('fail').hidden = false; throw e; }

const cam = { x: 0, y: 0, zoom: 1, tz: 1, w: 1, h: 1, follow: null };
const st = {
  scene: 'sistema', tool: 'select', type: 'roccioso', size: {}, orbit: true, power: 1, force: 1, mat: 'polvere', width: 60, cover: .15,
  playing: true, speed: 1, slow: 1, grid: true, trails: true, forces: false, sel: null, hover: null, mouse: null, drag: null, shake: 0,
};
for (const k in TYPES) st.size[k] = TYPES[k].def;
const history = [];
const sound = new Sound(), SOUND_KEY = 'gravy-suoni', STYLE_KEY = 'gravy-musica';
// '1' tutto, '2' solo gli effetti, '0' silenzio
try { const s = localStorage.getItem(SOUND_KEY); sound.on = s !== '0'; sound.music = s !== '2'; if (localStorage.getItem(STYLE_KEY) === 'idm') sound.style = 'idm'; } catch { /* memoria del browser non disponibile */ }
// touchend e click: su iOS sono i gesti che sbloccano l'audio con certezza
for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(type, () => sound.unlock(), true);
document.addEventListener('visibilitychange', () => sound.setVisible(!document.hidden));

// --------------------------------------------------------------- coordinate
const toWorld = (sx, sy) => ({ x: cam.x + (sx - cam.w / 2) / cam.zoom, y: cam.y - (sy - cam.h / 2) / cam.zoom });
const toScreen = (x, y) => [(x - cam.x) * cam.zoom + cam.w / 2, cam.h / 2 - (y - cam.y) * cam.zoom];
const lerpPos = b => {
  // stessa interpolazione dei granelli, così anelli e frecce non tremano
  const back = (1 - alpha) * DT;
  return b.hole ? [b.px + (b.x - b.px) * alpha, b.py + (b.y - b.py) * alpha] : [b.x - b.vx * back, b.y - b.vy * back];
};
let alpha = 1;

// ----------------------------------------------------------------- interfaccia
const ICON = {
  select: '<path d="M6 4l12 7-5.5 1.5L10 18z"/>', create: '<circle cx="12" cy="12" r="6.5"/><path d="M12 9.5v5M9.5 12h5"/>',
  slice: '<path d="M4 19L20 5"/><path d="M8.5 9A5.5 5.5 0 0115 6.7M16 14.5a5.5 5.5 0 01-6.5 2.8"/>',
  explode: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>',
  spray: '<path d="M8 10h7v10H8zM9.5 10V7h4v3"/><path d="M17 6h.01M20 4h.01M20 8h.01M17 2.5h.01" stroke-width="2.2"/>',
  pause: '<path d="M9 6v12M15 6v12" stroke-width="2.5"/>', play: '<path d="M8 5.5v13l10-6.5z" fill="currentColor"/>',
};
const svg = k => `<svg viewBox="0 0 24 24">${ICON[k]}</svg>`;
const TOOLS = [['select', 'Seleziona', '1'], ['create', 'Crea', '2'], ['slice', 'Taglia', '3'], ['explode', 'Esplodi', '4'], ['spray', 'Spruzza', '5']];
$('tools').innerHTML = TOOLS.map(([k, l, n]) => `<button data-tool="${k}" title="${l} (${n})">${svg(k)}${l}</button>`).join('');
$('cards').innerHTML = Object.entries(SCENES).map(([k, s]) => `<button data-scene="${k}"><canvas aria-hidden="true"></canvas><b>${s.label}</b><small>${s.hint}</small></button>`).join('');
$('keys').innerHTML = [['Trascina il vuoto', 'sposta la vista'], ['Rotella o pizzico', 'zoom'], ['Tasto destro', 'sposta la vista con ogni strumento'], ['Trascina un corpo', 'lo riposiziona'],
  ['Trascina la freccia', 'cambia il vettore velocità'], ['Spazio', 'pausa'], ['Virgola, punto', 'rallenta, accelera'], ['1 2 3 4 5', 'strumenti'], ['F', 'segue il corpo selezionato'], ['Canc', 'elimina'], ['Z', 'annulla'], ['R', 'ricomincia'], ['G, T, V', 'griglia, scie, forze sui corpi'], ['M', 'suoni: tutti, solo effetti, nessuno'], ['I', 'modalità IDM: i corpi suonano, forze, calore e onde trasformano il suono'], ['S', 'scenari'], ['L', 'passa all’inglese'], ['C', 'nasconde i pannelli']]
  .map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
for (const id of ['tools', 'cards', 'keys']) localize($(id));

const fill = el => el.style.setProperty('--p', (100 * (el.value - el.min) / (el.max - el.min)) + '%');
const setRange = (el, v) => { el.value = v; fill(el); };
document.addEventListener('input', e => e.target.type === 'range' && fill(e.target), true);

let hintTimer;
function hint(t, ms = 5500) { $('hint').textContent = t; $('hint').classList.remove('off'); clearTimeout(hintTimer); hintTimer = setTimeout(() => $('hint').classList.add('off'), ms); }

function setTool(t) {
  st.tool = t; st.drag = null;
  for (const b of $('tools').children) b.setAttribute('aria-pressed', b.dataset.tool === t);
  $('gl').style.cursor = t === 'select' ? 'grab' : 'crosshair';
  const range = (id, label, min, max, step) => `<div class="f"><label for="${id}">${label} <output id="o_${id}"></output></label><input id="${id}" type="range" min="${min}" max="${max}" step="${step}"></div>`;
  const kinds = (all, on) => `<div id="types">${Object.entries(all).map(([k, v]) => `<button data-type="${k}" aria-pressed="${k === on}"><i style="background:radial-gradient(circle at 32% 30%,${v.sw[0]},${v.sw[1]} 85%)${v.hole ? `;background:#000;box-shadow:0 0 0 2px ${v.sw[1]}` : ''}"></i>${tr(v.label)}</button>`).join('')}</div>`;
  const orbitBtn = title => `<button id="orbitBtn" aria-pressed="${st.orbit}" title="${title}">${tr('Orbita')}</button>`;
  const wire = pick => {                // scelta del tipo e pulsante Orbita, comuni a Crea e Spruzza
    $('types').onclick = e => { const b = e.target.closest('button'); if (!b) return; for (const q of $('types').children) q.setAttribute('aria-pressed', q === b); pick(b.dataset.type); };
    $('orbitBtn').onclick = e => { st.orbit = !st.orbit; e.currentTarget.setAttribute('aria-pressed', st.orbit); };
  };
  const c = $('ctx');
  if (t === 'create') {
    c.innerHTML = kinds(TYPES, st.type) + range('size', tr('Massa'), 0, 1, .01) + orbitBtn(tr('Un clic senza trascinare lancia il corpo in orbita circolare'));
    const el = $('size'), sync = () => {
      const T = TYPES[st.type]; setRange(el, Math.log(st.size[st.type] / T.min) / Math.log(T.max / T.min));
      $('o_size').textContent = nice(massOf(st.type, st.size[st.type]) / 1e6);
    };
    el.oninput = () => { const T = TYPES[st.type]; st.size[st.type] = T.min * Math.pow(T.max / T.min, +el.value); sync(); };
    wire(k => { st.type = k; sync(); }); sync();
  } else if (t === 'spray') {
    c.innerHTML = kinds(SPRAY, st.mat) + range('width', tr('Larghezza'), Math.log(12), Math.log(400), .01) + range('cover', tr('Densità'), .03, .4, .01) + orbitBtn(tr('Ogni granello parte in orbita circolare attorno al corpo dominante'));
    const sync = () => { setRange($('width'), Math.log(st.width)); $('o_width').textContent = fmt(st.width, 0); setRange($('cover'), st.cover); $('o_cover').textContent = fmt(100 * st.cover, 0) + '%'; };
    $('width').oninput = e => { st.width = Math.exp(+e.target.value); sync(); }; $('cover').oninput = e => { st.cover = +e.target.value; sync(); };
    wire(k => { st.mat = k; }); sync();
  } else if (t === 'explode' || t === 'slice') {
    const boom = t === 'explode', k = boom ? 'power' : 'force';
    c.innerHTML = `<p>${boom ? tr('Tocca un corpo: l’onda d’urto parte da quel punto.') : tr('Traccia una linea attraverso uno o più corpi.')}</p>${range(k, boom ? tr('Potenza') : tr('Spinta'), boom ? .15 : 0, boom ? 3 : 2, .05)}`;
    const el = $(k), sync = () => { $('o_' + k).textContent = fmt(st[k], 2) + '×'; };
    setRange(el, st[k]); sync(); el.oninput = () => { st[k] = +el.value; sync(); };
  } else c.innerHTML = '';
}
$('tools').onclick = e => { const b = e.target.closest('button'); if (b) setTool(b.dataset.tool); };

function setPlaying(p) { st.playing = p; $('play').innerHTML = svg(p ? 'pause' : 'play'); $('play').setAttribute('aria-label', p ? tr('Pausa') : tr('Riprendi')); }
$('play').onclick = () => setPlaying(!st.playing);
function setSpeed(e) { if (Math.abs(e) < 0.13) e = 0; e = clamp(e, -4, 2); st.speed = 2 ** e; setRange($('speed'), e); $('oTime').textContent = fmt(st.speed, st.speed < 1 ? 2 : 1) + '×'; }
$('speed').oninput = e => setSpeed(+e.target.value);

function menu(btn, el, open) { el.hidden = !open; btn.setAttribute('aria-expanded', open); }
// scelta dello scenario: copre tutto all'avvio e quando la si riapre, mentre la scena continua sullo sfondo
function gallery(open) {
  menu($('sceneBtn'), $('scenes'), open); document.body.classList.toggle('picking', open);
  if (open) { menu($('helpBtn'), $('help'), false); st.drag = null; $('cards').querySelector('[aria-current=true]')?.focus({ preventScroll: true }); } else document.activeElement?.blur?.();
}
$('sceneBtn').onclick = () => gallery(true);
$('closeScenes').onclick = () => gallery(false);
$('helpBtn').onclick = () => menu($('helpBtn'), $('help'), $('help').hidden);
$('cards').onclick = e => { const b = e.target.closest('button'); if (b) { load(b.dataset.scene); gallery(false); } };
const toggle = (id, k) => { st[k] = !st[k]; $(id).setAttribute('aria-pressed', st[k]); };
$('gridBtn').onclick = () => toggle('gridBtn', 'grid');
$('trailBtn').onclick = () => toggle('trailBtn', 'trails');
$('forceBtn').onclick = () => { toggle('forceBtn', 'forces'); if (st.forces) hint(tr('Frecce azzurre: l’attrazione di ogni altro corpo. Freccia arancione: la risultante.')); };
const SOUNDS = { 1: 'Suoni: sottofondo ed effetti', 2: 'Suoni: solo effetti', 0: 'Suoni: spenti', idm: 'Suoni: IDM, la suonano i corpi' };
const soundMode = () => !sound.on ? 0 : sound.music ? 1 : 2;
const soundText = () => tr(SOUNDS[sound.on && sound.idm ? 'idm' : soundMode()]);
const syncSound = () => { const b = $('soundBtn'); b.dataset.mode = soundMode(); b.title = soundText() + ' (M)'; b.setAttribute('aria-label', soundText()); $('idmBtn').setAttribute('aria-pressed', sound.on && sound.idm); };
function setSound(m, style = sound.style) {
  sound.style = style; sound.setMusic(m === 1); sound.setOn(m > 0);
  syncSound(); hint(soundText() + '.', 2000); try { localStorage.setItem(SOUND_KEY, m); localStorage.setItem(STYLE_KEY, style); } catch { /* come sopra */ }
}
$('soundBtn').onclick = () => setSound([1, 2, 0][soundMode()]);
// accende la modalità IDM anche a suoni spenti; se è già attiva torna al sottofondo
$('idmBtn').onclick = () => setSound(1, sound.on && sound.idm ? 'ambiente' : 'idm');
syncSound();
// i testi fissi li riscrive setLang, qui quelli che dipendono dallo stato
function syncLang() {
  const b = $('langBtn'), en = lang() === 'en';
  b.textContent = en ? 'Italiano' : 'English'; b.lang = en ? 'it' : 'en';
  setTool(st.tool); setPlaying(st.playing); setSpeed(Math.log2(st.speed)); syncSound(); select(st.sel); stat();
  $('sceneName').textContent = tr(SCENES[st.scene].label);
}
function switchLang() {
  setLang(lang() === 'en' ? 'it' : 'en'); syncLang(); hint(tr('Lingua: italiano.'), 2000);
  try { localStorage.setItem(LANG_KEY, lang()); } catch { /* come sopra */ }
}
$('langBtn').onclick = switchLang;
$('restart').onclick = () => load(st.scene);
$('undo').onclick = undo;

function load(key) {
  dropStroke(); st.scene = key; loadScene(sim, key); select(null); cam.follow = null; history.length = 0; $('undo').disabled = true;
  R.reset(1 + Object.keys(SCENES).indexOf(key) * 2.37); acc = 0; alpha = 1;
  const v = SCENES[key].view; cam.x = 0; cam.y = 0; cam.zoom = cam.tz = Math.min(cam.h / v, cam.w / (v * 1.05));
  $('sceneName').textContent = tr(SCENES[key].label);
  for (const b of $('cards').children) b.setAttribute('aria-current', b.dataset.scene === key);
  hint(tr(SCENES[key].hint)); setPlaying(true);
}
function remember() { history.push(sim.save()); if (history.length > 14) history.shift(); $('undo').disabled = false; }
// annulla e nuovo scenario interrompono il tratto in corso, che altrimenti continuerebbe senza poterlo annullare
function dropStroke() { if (st.drag?.kind === 'spray') st.drag = null; }
function undo() {
  dropStroke();
  const s = history.pop(); if (!s) return;
  const id = st.sel?.id, f = cam.follow?.id; sim.restore(s); $('undo').disabled = !history.length;
  const all = [...sim.all()]; select(all.find(b => b.id === id) || null); cam.follow = all.find(b => b.id === f) || null; syncFollow();
}

// ------------------------------------------------------------------ ispettore
function kindOf(b) {
  if (b.hole) return b.jet?.on ? 'Quasar' : 'Buco nero';
  if (b.star > b.count / 2) return b.count > 300 ? 'Stella' : 'Brace stellare';
  if (b.ice > b.count / 2 && b.count <= TYPES.ghiaccio.max) return 'Cometa';
  return b.count > 900 ? 'Gigante' : b.count > 220 ? 'Pianeta' : b.count > 70 ? 'Luna' : 'Asteroide';
}
function select(b) { st.sel = b; if (b) $('hint').classList.add('off'); $('insp').hidden = !b; if (b) { $('iName').textContent = tr(b.name); panel(true); syncFollow(); } }
const syncFollow = () => $('insp').querySelector('[data-act=follow]').setAttribute('aria-pressed', !!st.sel && cam.follow === st.sel);
function panel(force) {
  const b = st.sel; if (!b) return;
  const act = document.activeElement, busy = el => !force && act === el && st.sliding === el;
  $('iKind').textContent = b.hole ? tr(kindOf(b)) : tr('{a}, {n} granelli', { a: tr(kindOf(b)), n: fmt(b.count, 0) });
  const v = Math.hypot(b.vx, b.vy), a = (Math.atan2(b.vy, b.vx) * 57.2958 + 360) % 360;
  if (!busy($('iMass'))) setRange($('iMass'), Math.log10(b.m)); $('oMass').textContent = tr('{n} Terre', { n: nice(b.m / 1e6) });
  if (!busy($('iSpeed'))) setRange($('iSpeed'), v); $('oSpeed').textContent = fmt(v / 10) + ' km/s';
  if (!busy($('iDir'))) setRange($('iDir'), a); $('oDir').textContent = fmt(a, 0) + '°';
}
for (const id of ['iMass', 'iSpeed', 'iDir']) {
  const el = $(id);
  el.addEventListener('input', () => {
    const b = st.sel; if (!b) return;
    if (st.sliding !== el) { remember(); st.sliding = el; }
    if (id === 'iMass') sim.setMass(b, 10 ** +el.value);
    else {
      const v = id === 'iSpeed' ? +el.value : Math.hypot(b.vx, b.vy), a = id === 'iDir' ? +el.value / 57.2958 : (v || b.vx || b.vy ? Math.atan2(b.vy, b.vx) : +$('iDir').value / 57.2958);
      sim.setVelocity(b, Math.cos(a) * Math.max(v, .01), Math.sin(a) * Math.max(v, .01));
    }
    panel();
  });
  el.addEventListener('change', () => { st.sliding = null; });
}
function act(k) {
  const b = st.sel; if (!b) return;
  if (k === 'follow') { cam.follow = cam.follow === b ? null : b; syncFollow(); return; }
  if (k === 'orbit' && !sim.dominant(b.x, b.y, b)) { hint(tr('Qui non c’è nessun corpo attorno a cui orbitare.'), 3000); return; }
  if (k === 'rings') {
    const { no, tide } = rings(sim, b, remember), V = { a: tr(b.name), b: tide && tr(tide.name) };
    if (no === 'limit') limitHint();
    else if (no) hint(no === 'small' ? tr('{a} è troppo piccolo per avere anelli.', V) : no === 'full' ? tr('{a} ha già tutti gli anelli che può avere.', V) : tr('Troppo vicino al bordo dello spazio simulato.'), 3000);
    else if (tide) hint(tr('{b} è vicino: la sua marea disperderà presto l’anello di {a}.', V), 4500);
    return;
  }
  remember();
  if (k === 'stop') sim.setVelocity(b, 0, 0);
  else if (k === 'orbit') {
    const c = sim.dominant(b.x, b.y, b), dir = (b.x - c.x) * (b.vy - c.vy) - (b.y - c.y) * (b.vx - c.vx) < 0 ? -1 : 1, o = sim.circular(b.x, b.y, b, b.m, dir);
    sim.setVelocity(b, o.vx, o.vy); hint(tr('{a} ora orbita attorno a {b}.', { a: tr(b.name), b: tr(c.name) }), 3000);
  } else if (k === 'delete') { sound.remove(b.m, b.x, b.y); sim.remove(b); select(null); }
  else if (k === 'explode') boom(b, b.x, b.y);
  else if (k === 'split') {
    if (b.hole) { history.pop(); hint(tr('Un buco nero non si spezza.'), 3000); return; }
    const a = Math.random() * 6.283, c = Math.cos(a) * b.R * 1.3, s = Math.sin(a) * b.R * 1.3;
    sim.slice(b.x - c, b.y - s, b.x + c, b.y + s, Math.max(.6, st.force));
  }
}
$('insp').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) act(b.dataset.act); });
$('iClose').onclick = () => select(null);

function boom(b, x, y) {
  sim.explode(b, x, y, st.power);
  if (b === st.sel && !b.hole && st.power > .5) select(null);
  if (!calm) st.shake = Math.min(1, st.shake + .35 * Math.sqrt(st.power) * clamp(b.R * cam.zoom / 60, .3, 1.6));
}

// ------------------------------------------------------------------- puntatore
const gl = $('gl'), ptr = new Map();
let pinch = null;
const arrowTip = b => { const [x, y] = lerpPos(b), v = Math.hypot(b.vx, b.vy) + 1e-6, off = b.R + 8 / cam.zoom; return [x + b.vx / v * off + b.vx * VEL, y + b.vy / v * off + b.vy * VEL]; };

gl.addEventListener('contextmenu', e => e.preventDefault());
gl.addEventListener('pointerdown', e => {
  gl.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]);
  menu($('helpBtn'), $('help'), false); document.activeElement?.blur?.();
  if (ptr.size === 2) { st.drag = null; const [a, b] = [...ptr.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: cam.zoom, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; return; }
  const w = toWorld(e.clientX, e.clientY), base = { sx: e.clientX, sy: e.clientY, x: w.x, y: w.y, cx: w.x, cy: w.y, moved: false };
  st.mouse = [e.clientX, e.clientY];
  if (e.button !== 0) { st.drag = { ...base, kind: 'pan' }; return; }
  if (st.tool === 'select') {
    const touch = e.pointerType === 'touch';
    if (st.sel) { const t = toScreen(...arrowTip(st.sel)); if (Math.hypot(t[0] - e.clientX, t[1] - e.clientY) < (touch ? 26 : 15)) { remember(); st.drag = { ...base, kind: 'vel', b: st.sel }; return; } }
    const b = sim.pick(w.x, w.y, (touch ? 18 : 8) / cam.zoom);
    if (b) { select(b); st.drag = { ...base, kind: 'move', b }; } else st.drag = { ...base, kind: 'pan', empty: true };
  } else st.drag = { ...base, kind: st.tool };
  if (st.tool === 'spray') Object.assign(st.drag, {
    stroke: new Stroke(sim, { key: st.mat, R: st.width / 2, cover: st.cover, orbit: st.orbit, before: remember }),
    todo: [[w.x, w.y]], at: [e.clientX, e.clientY], touch: e.pointerType === 'touch', t0: performance.now(),
  });
});
gl.addEventListener('pointermove', e => {
  if (ptr.has(e.pointerId)) ptr.set(e.pointerId, [e.clientX, e.clientY]);
  if (pinch && ptr.size >= 2) {
    const [a, b] = [...ptr.values()], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    cam.x -= (m[0] - pinch.m[0]) / cam.zoom; cam.y += (m[1] - pinch.m[1]) / cam.zoom; pinch.m = m;
    zoomAt(clamp(pinch.z * d / pinch.d, minZoom(), 6), ...m); cam.tz = cam.zoom; return;
  }
  st.mouse = [e.clientX, e.clientY];
  const D = st.drag, w = toWorld(e.clientX, e.clientY);
  if (!D) return;
  const dx = w.x - D.cx, dy = w.y - D.cy;
  if (!D.moved && Math.hypot(e.clientX - D.sx, e.clientY - D.sy) > 5) { D.moved = true; if (D.kind === 'move') remember(); if (D.kind === 'pan') { if (cam.follow) { cam.follow = null; syncFollow(); } gl.style.cursor = 'grabbing'; } }
  if (!D.moved) return;
  if (D.kind === 'pan') { cam.x -= dx; cam.y -= dy; cam.x = clamp(cam.x, -WORLD, WORLD); cam.y = clamp(cam.y, -WORLD, WORLD); return; }
  // il segmento va da schermo a schermo: se la vista segue un corpo, il suo moto non conta come tratto
  if (D.kind === 'spray') { const a = toWorld(...D.at); D.todo.push([a.x, a.y, w.x, w.y]); D.at = [e.clientX, e.clientY]; }
  D.cx = w.x; D.cy = w.y;
  if (D.kind === 'move' && D.b.alive) sim.translate(D.b, dx, dy);
});
const end = e => {
  ptr.delete(e.pointerId); if (ptr.size < 2) pinch = null;
  const D = st.drag; st.drag = null; if (st.tool === 'select') gl.style.cursor = 'grab';
  if (!D || e.type === 'pointercancel') return;
  const w = toWorld(e.clientX, e.clientY);
  if (D.kind === 'pan' && D.empty && !D.moved) select(null);
  else if (D.kind === 'create') launch(D, w);
  else if (D.kind === 'spray') spray(D, true);
  else if (D.kind === 'explode') {
    remember();
    const b = sim.pick(w.x, w.y, 14 / cam.zoom);
    boom(b || { R: 70, m: 1.2e6, vx: 0, vy: 0 }, w.x, w.y);
  } else if (D.kind === 'slice' && D.moved) {
    remember();
    if (!sim.slice(D.x, D.y, w.x, w.y, st.force)) { history.pop(); $('undo').disabled = !history.length; hint(tr('La linea non ha attraversato nessun corpo.'), 2500); }
    else if (!calm) st.shake = Math.min(1, st.shake + .12);
  }
};
gl.addEventListener('pointerup', end); gl.addEventListener('pointercancel', end);
gl.addEventListener('pointerleave', () => { if (!st.drag) st.mouse = null; });

// Deposita la parte di tratto in attesa. Al tocco aspetta un attimo prima di cominciare: se arriva il secondo dito era un pizzico,
// e il tratto si perde senza aver lasciato nulla
const PINCH_WAIT = 220;
function spray(D, end) {
  if (!end && D.touch && !(D.moved && performance.now() - D.t0 > PINCH_WAIT)) return;
  const S = D.stroke;
  for (const q of D.todo) if (q.length === 2) S.dab(...q); else S.line(...q);
  D.todo.length = 0;
  if (S.full && D.told !== 'full') { D.told = 'full'; limitHint(); }
  else if (S.edge && !D.told) { D.told = 'edge'; hint(tr('Troppo vicino al bordo dello spazio simulato.'), 3000); }
}
const limitHint = () => hint(tr('Limite di {n} granelli raggiunto: elimina qualcosa o riduci la massa.', { n: fmt(sim.max, 0) }), 4000);

function launchVelocity(D) {
  const T = TYPES[st.type], m = massOf(st.type, st.size[st.type]);
  if (D.moved) return { vx: (D.cx - D.x) / VEL, vy: (D.cy - D.y) / VEL };
  return (st.orbit && !(T.hole && !sim.n) && sim.circular(D.x, D.y, null, m)) || { vx: 0, vy: 0 };
}
function launch(D) {
  const T = TYPES[st.type], size = st.size[st.type];
  if (!T.hole && sim.n + size > sim.max) { limitHint(); return; }
  if (Math.max(Math.abs(D.x), Math.abs(D.y)) > WORLD - 150) { hint(tr('Troppo vicino al bordo dello spazio simulato.'), 3000); return; }
  remember();
  const v = launchVelocity(D);
  spawn(sim, st.type, { x: D.x, y: D.y, vx: v.vx, vy: v.vy, size, spin: T.hole ? 0 : (Math.random() - .3) * .5 });
  sound.create(massOf(st.type, size), D.x, D.y);
}
const minZoom = () => Math.min(cam.w, cam.h) / (2.2 * WORLD);   // tutto lo spazio in vista, con un margine
function zoomAt(z, sx, sy) { const a = toWorld(sx, sy); cam.zoom = z; const b = toWorld(sx, sy); cam.x += a.x - b.x; cam.y += a.y - b.y; }
gl.addEventListener('wheel', e => { e.preventDefault(); const k = e.deltaMode === 1 ? 20 : 1; cam.tz = clamp(cam.tz * Math.exp(-e.deltaY * k * (e.ctrlKey ? .01 : .0016)), minZoom(), 6); cam.zp = [e.clientX, e.clientY]; }, { passive: false });

addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey) { if (e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); } return; }
  if (e.key.toLowerCase() === 'l') { if (!e.repeat) switchLang(); return; }
  if (!$('scenes').hidden) { if (e.key === 'Escape') gallery(false); return; }
  const k = e.key.toLowerCase(), t = TOOLS.find(q => q[2] === k);
  if (e.target.type === 'range' && k.startsWith('arrow')) return;
  if (t) setTool(t[0]);
  else if (k === ' ') { e.preventDefault(); if (!e.repeat) setPlaying(!st.playing); }
  else if (k === ',') setSpeed(Math.log2(st.speed) - .5); else if (k === '.') setSpeed(Math.log2(st.speed) + .5);
  else if (k === 'z') undo(); else if (k === 'r') load(st.scene); else if (k === 'g') $('gridBtn').click(); else if (k === 't') $('trailBtn').click(); else if (k === 'v') $('forceBtn').click(); else if (k === 'm') $('soundBtn').click(); else if (k === 'i') $('idmBtn').click(); else if (k === 'h') $('helpBtn').click(); else if (k === 's') gallery(true);
  else if (k === 'f') act('follow'); else if (k === 'delete' || k === 'backspace') act('delete');
  else if (k === 'c') for (const q of document.querySelectorAll('header,#view,footer')) q.hidden = !q.hidden;
  else if (k === 'escape') { select(null); menu($('helpBtn'), $('help'), false); setTool('select'); }
});

// ----------------------------------------------------- disegno vettoriale sopra la scena
const INK = '243,236,225';
let pathCache = null, pathAge = 0;
function drawPath(P, x, y) {
  const p = P.path, n = p.length / 2; if (!n) return;
  let [ax, ay] = toScreen(x, y);
  ctx.lineWidth = 1.5;
  for (let i = 0; i < n; i += 4) {
    const [bx, by] = toScreen(p[i * 2], p[i * 2 + 1]);
    if ((i >> 2) % 2 === 0) { ctx.strokeStyle = `rgba(${INK},${.75 * (1 - i / n)})`; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); }
    ax = bx; ay = by;
  }
  if (P.hit) { const [hx, hy] = toScreen(p[2 * n - 2], p[2 * n - 1]); ctx.strokeStyle = '#ff8a66'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(hx - 6, hy - 6); ctx.lineTo(hx + 6, hy + 6); ctx.moveTo(hx + 6, hy - 6); ctx.lineTo(hx - 6, hy + 6); ctx.stroke(); }
}
function arrow(x0, y0, x1, y1, handle) {
  const a = Math.atan2(y1 - y0, x1 - x0);
  ctx.strokeStyle = ctx.fillStyle = `rgb(${INK})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  if (handle) { ctx.beginPath(); ctx.arc(x1, y1, 7, 0, 7); ctx.fillStyle = '#0b1112'; ctx.fill(); ctx.stroke(); ctx.fillStyle = `rgb(${INK})`; ctx.beginPath(); ctx.arc(x1, y1, 2.5, 0, 7); ctx.fill(); }
  else { ctx.beginPath(); ctx.moveTo(x1 + Math.cos(a) * 4, y1 + Math.sin(a) * 4); ctx.lineTo(x1 - Math.cos(a - .5) * 11, y1 - Math.sin(a - .5) * 11); ctx.lineTo(x1 - Math.cos(a + .5) * 11, y1 - Math.sin(a + .5) * 11); ctx.fill(); }
}
function label(t, x, y) { ctx.font = '500 15px Jost,Futura,sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(3,6,6,.7)'; ctx.strokeText(t, x, y); ctx.fillStyle = `rgb(${INK})`; ctx.fillText(t, x, y); }

// Forze sui corpi: una freccia sottile per ogni corpo che attira (e una per la polvere sciolta), una spessa per la risultante.
// Le frecce di uno stesso corpo hanno la stessa scala, quindi la risultante è la loro somma geometrica;
// da un corpo all'altro la lunghezza segue il logaritmo, perché le forze coprono vari ordini di grandezza.
const FORCE = { min: 1e5, max: 1e9, short: 36, long: 150, bodies: 24, part: '#9fd3e6', sum: '#ff8a66' };
function vector(x, y, dx, dy, color, w) {
  const l = Math.hypot(dx, dy), c = dx / l, s = dy / l, h = Math.min(l, 5 + w * 2.2), hw = h * .5, X = x + dx, Y = y + dy, bx = X - c * h, by = Y - s * h;
  const shape = () => { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(bx, by); ctx.stroke(); ctx.beginPath(); ctx.moveTo(X, Y); ctx.lineTo(bx - s * hw, by + c * hw); ctx.lineTo(bx + s * hw, by - c * hw); ctx.closePath(); };
  ctx.strokeStyle = 'rgba(3,6,6,.7)'; ctx.lineWidth = w + 1.6; shape(); ctx.lineWidth = 1.6; ctx.stroke();   // bordo scuro, per leggerle sopra le stelle
  ctx.strokeStyle = ctx.fillStyle = color; ctx.lineWidth = w; shape(); ctx.fill();
}
function drawForces() {
  const list = [...sim.all()].filter(b => b.hole || b.count > 14 || b === st.sel).sort((a, b) => (b === st.sel) - (a === st.sel) || b.m - a.m).slice(0, FORCE.bodies);
  for (const b of list) {
    const [x, y] = toScreen(...lerpPos(b));
    if (x < -FORCE.long || y < -FORCE.long || x > cam.w + FORCE.long || y > cam.h + FORCE.long) continue;
    const F = sim.forces(b), top = Math.max(Math.hypot(F.fx, F.fy), ...F.parts.map(p => Math.hypot(p.fx, p.fy)));
    if (top < 1) continue;                    // corpo solo: nessuna forza
    const t = clamp(Math.log(top / FORCE.min) / Math.log(FORCE.max / FORCE.min), 0, 1), k = (FORCE.short + (FORCE.long - FORCE.short) * t) / top;
    if (Math.hypot(F.fx, F.fy) * k > 4) vector(x, y, F.fx * k, -F.fy * k, FORCE.sum, 7);
    for (const p of F.parts) if (Math.hypot(p.fx, p.fy) * k > 6) vector(x, y, p.fx * k, -p.fy * k, FORCE.part, 1.8);
  }
}

function overlay(frame) {
  const d = Math.min(devicePixelRatio || 1, 2);
  ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, cam.w, cam.h); ctx.lineCap = 'round';
  if (st.trails) for (const b of sim.bodies) {
    if (b !== st.sel && (b.count < 55 || sim.time - b.born < 1.5 && sim.time > 2 || sim.holes.some(h => Math.hypot(h.x - b.x, h.y - b.y) < h.R * 6))) continue;
    const t = b.trail, n = t.length / 2; if (n < 4) continue;
    const seg = 10, sel = b === st.sel; ctx.lineWidth = sel ? 1.6 : 1.1;
    for (let s = 0; s < seg; s++) {
      const i0 = Math.floor(n * s / seg), i1 = Math.min(n - 1, Math.floor(n * (s + 1) / seg)); if (i1 <= i0) continue;
      ctx.strokeStyle = `rgba(${INK},${(sel ? .5 : .24) * ((s + 1) / seg) ** 1.6})`; ctx.beginPath();
      for (let i = i0; i <= i1; i++) { const p = toScreen(t[i * 2], t[i * 2 + 1]); i === i0 ? ctx.moveTo(...p) : ctx.lineTo(...p); }
      ctx.stroke();
    }
  }
  if (st.forces) drawForces();
  const D = st.drag;
  if (st.tool === 'select' && !D && st.mouse && frame % 4 === 0) { const w = toWorld(...st.mouse); st.hover = sim.pick(w.x, w.y, 6 / cam.zoom); }
  if (st.tool !== 'select' || !st.mouse) st.hover = null;
  if (st.hover?.alive && st.hover !== st.sel) { const [x, y] = toScreen(...lerpPos(st.hover)); label(tr(st.hover.name), x, y - st.hover.R * cam.zoom - 12); }

  const b = st.sel;
  if (b) {
    const [wx, wy] = lerpPos(b), [x, y] = toScreen(wx, wy), r = b.R * cam.zoom + 8;
    if (!pathCache || pathAge++ > 2 || D) { pathCache = sim.predict(b); pathAge = 0; }
    drawPath(pathCache, wx, wy);
    ctx.strokeStyle = `rgba(${INK},.85)`; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke();
    const v = Math.hypot(b.vx, b.vy), t = v > .5 ? toScreen(...arrowTip(b)) : [x + r, y], a = v > .5 ? Math.atan2(-b.vy, b.vx) : 0;
    arrow(x + Math.cos(a) * r, y + Math.sin(a) * r, t[0], t[1], true);
    label(tr(b.name), x, y + (b.vy > 0 ? r + 20 : -r - 10));
  } else pathCache = null;

  if (st.tool === 'create' && st.mouse && !pinch) {
    const w = D?.kind === 'create' ? D : { ...toWorld(...st.mouse), moved: false };
    if (!D || D.kind === 'create') {
      const T = TYPES[st.type], rr = radiusOf(st.type, st.size[st.type]), [x, y] = toScreen(w.x, w.y), v = launchVelocity(w);
      ctx.fillStyle = T.hole ? '#000' : T.sw[0] + '55'; ctx.strokeStyle = T.hole ? T.sw[1] : T.sw[0]; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, rr * cam.zoom, 0, 7); ctx.fill(); ctx.stroke();
      if (v.vx || v.vy) { drawPath(sim.predict(null, { x: w.x, y: w.y, vx: v.vx, vy: v.vy, m: massOf(st.type, st.size[st.type]), R: rr }), w.x, w.y); }
      if (D?.moved) { const [tx, ty] = toScreen(D.cx, D.cy); arrow(x, y, tx, ty, false); label(fmt(Math.hypot(v.vx, v.vy) / 10) + ' km/s', tx, ty - 16); }
      else if (v.center && st.mouse) label(tr('orbita {a}', { a: tr(v.center.name) }), x, y - rr * cam.zoom - 12);
    }
  }
  if (st.tool === 'spray' && st.mouse && !pinch && (!D || D.kind === 'spray')) {
    const [x, y] = st.mouse, T = SPRAY[st.mat], r = Math.max(3, st.width / 2 * cam.zoom), w = toWorld(x, y), o = st.orbit && !D && sim.dominant(w.x, w.y);
    ctx.fillStyle = T.sw[0] + '22'; ctx.strokeStyle = T.sw[0]; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
    if (o) label(tr('orbita {a}', { a: tr(o.name) }), x, y - r - 12);
  }
  if (D?.kind === 'slice') {
    const [x0, y0] = toScreen(D.x, D.y), [x1, y1] = toScreen(D.cx, D.cy);
    const g = ctx.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, 'rgba(255,138,102,0)'); g.addColorStop(.15, '#ff8a66'); g.addColorStop(1, '#fff3e6');
    ctx.strokeStyle = g; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  }
  if (st.tool === 'explode' && st.mouse) {
    const [x, y] = st.mouse, w = toWorld(x, y), h = sim.pick(w.x, w.y, 14 / cam.zoom), r = (h ? h.R : 70) * (.5 + .5 * st.power) * cam.zoom;
    ctx.strokeStyle = 'rgba(255,138,102,.8)'; ctx.lineWidth = 1.5; ctx.setLineDash([3, 7]); ctx.beginPath(); ctx.arc(x, y, Math.max(10, r), 0, 7); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fillStyle = '#ff8a66'; ctx.fill();
  }
}

// ------------------------------------------------------------ miniature degli scenari
// La scena com'è alla partenza, con le orbite previste: una per fotogramma, così l'avvio non si blocca.
function thumbnails() {
  const lab = new Sim(sim.max), todo = [...$('cards').children], rgb = (r, g, b, k) => `rgb(${[r, g, b].map(v => Math.round(255 * Math.min(1, v * k) ** (1 / 2.2)))})`;
  const one = () => {
    const card = todo.shift(); if (!card) return;
    const key = card.dataset.scene, S = SCENES[key], cv = card.firstElementChild, g = cv.getContext('2d'), W = cv.width = 480, H = cv.height = 270, z = H / S.view * 1.05;
    lab.random = rng(7); loadScene(lab, key);
    const X = x => W / 2 + x * z, Y = y => H / 2 - y * z;
    g.globalCompositeOperation = 'lighter';
    const big = [...lab.all()].filter(b => b.hole || b.count > 40).sort((a, b) => b.m - a.m).slice(0, 16);
    for (const b of big) {
      const p = lab.predict(b, null, 560).path; g.lineWidth = 1.6;
      for (let i = 2; i < p.length; i += 8) { g.strokeStyle = `rgba(${INK},${.5 * (1 - i / p.length)})`; g.beginPath(); for (let j = i - 2; j <= Math.min(i + 6, p.length - 2); j += 2) g.lineTo(X(p[j]), Y(p[j + 1])); g.stroke(); }
    }
    for (const b of big) if (b.star > b.count / 2) {
      const i = lab.body.indexOf(lab.bodies.indexOf(b)), r = b.R * z * 4, q = g.createRadialGradient(X(b.x), Y(b.y), 0, X(b.x), Y(b.y), r), c = rgb(lab.cr[i], lab.cg[i], lab.cb[i], .9);
      q.addColorStop(0, c); q.addColorStop(1, 'transparent'); g.globalAlpha = .55; g.fillStyle = q; g.fillRect(X(b.x) - r, Y(b.y) - r, 2 * r, 2 * r); g.globalAlpha = 1;
    }
    g.globalCompositeOperation = 'source-over';
    for (let i = 0; i < lab.n; i++) {
      const lit = lab.mat[i] === STAR || lab.mat[i] === DUST ? 1.7 : 1.15, r = Math.max(.75, lab.r[i] * z * 1.25);
      g.fillStyle = rgb(lab.cr[i], lab.cg[i], lab.cb[i], lit); g.beginPath(); g.arc(X(lab.x[i]), Y(lab.y[i]), r, 0, 7); g.fill();
    }
    for (const h of lab.holes) { g.beginPath(); g.arc(X(h.x), Y(h.y), Math.max(4, h.R * z * 1.2), 0, 7); g.fillStyle = '#000'; g.strokeStyle = '#ffd9b8'; g.lineWidth = 2; g.shadowColor = '#ffb070'; g.shadowBlur = 14; g.fill(); g.stroke(); g.shadowBlur = 0; }
    requestAnimationFrame(one);
  };
  requestAnimationFrame(one);
}

// ---------------------------------------------------------------------- ciclo
let acc = 0, last = 0, frame = 0, ema = 16, simRate = 1;
const tune = { slow: 0, from: 0, wait: 0, scale: 1, done: false };
function fit() {
  cam.w = innerWidth; cam.h = innerHeight; const d = Math.min(devicePixelRatio || 1, 2);
  const W = Math.round(cam.w * d), H = Math.round(cam.h * d); if (over.width !== W || over.height !== H) { over.width = W; over.height = H; }
  R.resize(cam.w, cam.h, d);
}
function stat() {
  const q = simRate < .9 && st.playing ? tr(', tempo reale {v}×', { v: fmt(st.speed * simRate, 2) }) : '';
  $('stat').textContent = tr('{n} granelli, {f} fps', { n: fmt(sim.n, 0), f: Math.round(1000 / ema) }) + q;
}
function tick(now, forced) {
  const real = Math.min(.05, (now - last) / 1000 || .016); last = now; frame++;
  fit();
  // mentre si mira il tempo rallenta, così un bersaglio in movimento resta afferrabile
  const D = st.drag, aim = D && (D.kind === 'vel' || D.kind === 'create' || (D.kind === 'move' && D.moved) || D.kind === 'slice' || D.kind === 'spray');
  st.slow += ((aim ? .08 : 1) - st.slow) * Math.min(1, real * 9);
  if (D?.kind === 'spray') spray(D);
  let steps = 0;
  if (st.playing) {
    const want = real * st.speed * st.slow; acc += want;
    const t0 = performance.now();
    while (acc >= DT) { sim.step(); acc -= DT; steps++; if (performance.now() - t0 > 22) { acc = Math.min(acc, DT * .99); break; } }
    simRate += ((want > 0 ? Math.min(1, steps * DT / want) : 1) - simRate) * .03;
    alpha = clamp(acc / DT, 0, 1);
  }
  const time = sim.time - (1 - alpha) * DT;
  sound.frame({ x: cam.x, y: cam.y, zoom: cam.zoom, w: cam.w, h: cam.h }, real, { bodies: sim.bodies, holes: sim.holes, flow: st.playing ? st.speed : 0, waves: R.hear() });
  // all'avvio i granelli si assestano: le loro scintille non fanno rumore
  for (const e of sim.events) { R.event(e, time); if (e.type !== 'spark' || sim.time > 1.2) sound.event(e); }
  sim.events.length = 0;

  if (D?.kind === 'vel' && D.b.alive && st.mouse) {
    const w = toWorld(...st.mouse), [x, y] = lerpPos(D.b), dx = w.x - x, dy = w.y - y, l = Math.hypot(dx, dy) + 1e-6, v = Math.max(.6, l - D.b.R - 8 / cam.zoom) / VEL;
    sim.setVelocity(D.b, dx / l * v, dy / l * v); panel();
  }
  if (st.sel && !st.sel.alive) select(null);
  if (cam.follow && !cam.follow.alive) cam.follow = null;
  if (cam.follow) { const [x, y] = lerpPos(cam.follow), k = 1 - Math.exp(-real * 10); if (!cam.fx || cam.fb !== cam.follow) cam.fb = cam.follow; else { cam.x += x - cam.fx; cam.y += y - cam.fy; } cam.x += (x - cam.x) * k * .5; cam.y += (y - cam.y) * k * .5; cam.fx = x; cam.fy = y; } else cam.fb = null;
  if (Math.abs(cam.tz / cam.zoom - 1) > .001 && !pinch) { const z = cam.zoom * Math.pow(cam.tz / cam.zoom, 1 - Math.exp(-real * 14)); if (cam.follow || !cam.zp) cam.zoom = z; else zoomAt(z, ...cam.zp); }

  const sx = cam.x, sy = cam.y;
  if (st.shake > .002) { const a = st.shake * st.shake * 16 / cam.zoom, t = now * .045; cam.x += Math.sin(t * 1.7) * a; cam.y += Math.cos(t * 2.3) * a; st.shake *= Math.exp(-real * 3.6); }
  R.render({ sim, alpha, cam, steps, time, real: now / 1000, key: SCENES[st.scene].key, grid: st.grid ? 1 : 0, waves: 1 });
  overlay(frame);
  cam.x = sx; cam.y = sy;

  if (frame % 8 === 0) panel();
  ema += (real * 1000 - ema) * .05;
  if (frame % 24 === 0) stat();
  // Se la GPU non regge, abbassa la risoluzione interna invece dei fotogrammi. Se però non serve
  // (browser limitato a 30 fps, risparmio energetico) la ripristina e smette di provarci.
  if (!forced && document.visibilityState === 'visible' && !tune.done) {
    tune.slow = ema > 24 ? tune.slow + 1 : 0;
    if (tune.from) {
      if (++tune.wait > 80) { if (ema > tune.from * .9) { R.scale = tune.scale; tune.done = true; } tune.from = 0; tune.slow = 0; }
    } else if (tune.slow > 90 && R.scale > .55) { tune.from = ema; tune.scale = R.scale; tune.wait = 0; R.scale *= .75; }
  }
}
const loop = t => { tick(t); requestAnimationFrame(loop); };

fit(); setSpeed(0);
for (const el of document.querySelectorAll('input[type=range]')) fill(el);
load('sistema'); syncLang(); gallery(true); thumbnails();
requestAnimationFrame(loop);
globalThis.gravy = { sim, st, cam, R, sound, tick, load, setTool, gallery };
