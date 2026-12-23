// 1. Scrive in index.html la versione (hash) di script e stile: così la cache del browser non può mescolare
//    una pagina nuova con script vecchi. Con --check verifica soltanto che sia aggiornata.
// 2. Unisce tutto in dist/gravy.html, apribile con un doppio clic. Nessuna dipendenza.
import { readFileSync as read, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
const order = ['physics', 'scenes', 'spray', 'shaders', 'renderer', 'ripple', 'ambience', 'grains', 'growl', 'score', 'sub', 'idm', 'audio', 'i18n', 'main'];

const hash = createHash('sha256');
for (const f of [...order.map(n => `src/${n}.js`), 'style.css']) hash.update(read(f));
const v = hash.digest('hex').slice(0, 10), page = read('index.html', 'utf8');
const imports = Object.fromEntries(order.slice(0, -1).map(n => [`./src/${n}.js`, `./src/${n}.js?v=${v}`]));
const stamped = page.replace(/(href="style\.css|src="src\/main\.js)\?v=\w+/g, `$1?v=${v}`)
  .replace(/<script type="importmap">.*<\/script>/, `<script type="importmap">${JSON.stringify({ imports })}</script>`);
if (process.argv.includes('--check')) {
  if (stamped !== page) { console.error('FAIL index.html: versione dei file non aggiornata, esegui npm run build'); process.exit(1); }
  console.log('ok   index.html: versione dei file aggiornata'); process.exit(0);
}
if (stamped !== page) writeFileSync('index.html', stamped);

const js = order.map(name => {
  let s = read(`src/${name}.js`, 'utf8');
  const names = [...s.matchAll(/^export (?:const|class|function\*?) (\w+)/gm)].map(m => m[1]);
  for (const m of s.matchAll(/^export const (.+);/gm)) for (const q of m[1].matchAll(/(?:^|, )(\w+) = [\d]/g)) if (!names.includes(q[1])) names.push(q[1]);
  s = s.replace(/^import \* as (\w+) from '\.\/(\w+)\.js';/gm, 'const $1 = M_$2;')
    .replace(/^import \{([^}]+)\} from '\.\/(\w+)\.js';/gm, 'const {$1} = M_$2;').replace(/^export /gm, '');
  return `// ===== ${name}.js\nconst M_${name} = (() => {\n${s}\nreturn { ${names.join(', ')} };\n})();`;
}).join('\n\n');
const html = stamped.replace(/<script type="importmap">.*<\/script>\n/, '')
  .replace(`<link rel="stylesheet" href="style.css?v=${v}">`, () => `<style>\n${read('style.css', 'utf8')}</style>`)
  .replace(`<script type="module" src="src/main.js?v=${v}"></script>`, () => `<script type="module">\n${js}\n</script>`);
mkdirSync('dist', { recursive: true }); writeFileSync('dist/gravy.html', html);
console.log('dist/gravy.html', (html.length / 1024).toFixed(0) + ' KB');
