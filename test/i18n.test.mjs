// Ogni testo mostrato deve avere la versione inglese, con gli stessi segnaposto.
import { readFileSync as read } from 'node:fs';
import { EN } from '../src/i18n.js';
import { TYPES, SCENES } from '../src/scenes.js';
import { SPRAY } from '../src/spray.js';

const src = f => read(new URL('../' + f, import.meta.url), 'utf8');
const main = src('src/main.js'), scenes = src('src/scenes.js'), page = src('index.html').replace(/<(script|style)[\s\S]*?<\/\1>/g, '');
const quoted = s => [...s.matchAll(/'([^']+)'/g)].map(m => m[1]), line = start => main.split(start)[1].split('.map(')[0];
const same = new Set(['Gravy', '1×', '(L)', '1 2 3 4 5', 'F', 'Z', 'R', 'G, T, V', 'M', 'I', 'S', 'L', 'C',   // uguali nelle due lingue
  'Elia', 'Nyx', 'Aurea', 'Celeste', 'Vega', 'Aglaia', 'Berenice']);
const tools = [...line('const TOOLS = ').matchAll(/\['\w+', '([^']+)', '(\d)'\]/g)];
const used = [
  ...[...page.matchAll(/>([^<]+)</g)].map(m => m[1].trim()), ...[...page.matchAll(/ (?:title|aria-label)="([^"]+)"/g)].map(m => m[1]),
  ...[...main.matchAll(/\btr\('([^']+)'/g)].map(m => m[1]), ...tools.flatMap(m => [m[1], `${m[1]} (${m[2]})`]),
  ...quoted(line("$('keys').innerHTML = ")), ...quoted(main.split('const SOUNDS = ')[1].split('\n')[0]), ...quoted(main.split('function kindOf(b) {')[1].split('\n}')[0]),
  ...[TYPES, SPRAY].flatMap(q => Object.values(q)).map(q => q.label), ...Object.values(SCENES).flatMap(q => [q.label, q.hint]), ...[...scenes.matchAll(/name: '([^']+)'/g)].map(m => m[1]),
].filter(Boolean);
const missing = [...new Set(used)].filter(s => !same.has(s) && !Object.hasOwn(EN, s)), unused = Object.keys(EN).filter(s => !used.includes(s));
const marks = s => (s.match(/\{\w+\}/g) || []).sort().join(), broken = Object.entries(EN).filter(([a, b]) => !b || marks(a) !== marks(b)).map(q => q[0]);
for (const [what, list] of [['senza traduzione', missing], ['traduzioni inutilizzate', unused], ['segnaposto diversi', broken]]) console.log(list.length ? `FAIL ${what}: ${list.join(' | ')}` : `ok   inglese: nessun caso di "${what}"`);
process.exit(missing.length + unused.length + broken.length ? 1 : 0);
