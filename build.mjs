// Unisce tutto in dist/gravy.html, apribile con un doppio clic. Nessuna dipendenza.
import { readFileSync as read, writeFileSync, mkdirSync } from 'node:fs';
const order = ['physics', 'scenes', 'shaders', 'renderer', 'main'];
const js = order.map(name => {
  let s = read(`src/${name}.js`, 'utf8');
  const names = [...s.matchAll(/^export (?:const|class|function\*?) (\w+)/gm)].map(m => m[1]);
  for (const m of s.matchAll(/^export const (.+);/gm)) for (const q of m[1].matchAll(/(?:^|, )(\w+) = [\d]/g)) if (!names.includes(q[1])) names.push(q[1]);
  s = s.replace(/^import \* as (\w+) from '\.\/(\w+)\.js';/gm, 'const $1 = M_$2;')
    .replace(/^import \{([^}]+)\} from '\.\/(\w+)\.js';/gm, 'const {$1} = M_$2;').replace(/^export /gm, '');
  return `// ===== ${name}.js\nconst M_${name} = (() => {\n${s}\nreturn { ${names.join(', ')} };\n})();`;
}).join('\n\n');
const html = read('index.html', 'utf8')
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${read('style.css', 'utf8')}</style>`)
  .replace('<script type="module" src="src/main.js"></script>', () => `<script type="module">\n${js}\n</script>`);
mkdirSync('dist', { recursive: true }); writeFileSync('dist/gravy.html', html);
console.log('dist/gravy.html', (html.length / 1024).toFixed(0) + ' KB');
