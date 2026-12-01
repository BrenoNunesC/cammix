// Gera os pacotes de ícones (Lucide, licença ISC) só com os ícones usados no app.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'node_modules', 'lucide-static', 'icons');
const all = new Set(fs.readdirSync(SRC).filter(f => f.endsWith('.svg')).map(f => f.slice(0, -4)));

function walk(dir, skip) {
  const out = [];
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) { if (!skip.includes(f.name)) out.push(...walk(p, skip)); }
    else if (/\.(js|html)$/.test(f.name) && !/icon-data/.test(f.name)) out.push(p);
  }
  return out;
}
function used(files) {
  const names = new Set(['circle-help']);
  for (const f of files) {
    const txt = fs.readFileSync(f, 'utf8');
    for (const m of txt.matchAll(/['"`]([a-z][a-z0-9-]*)['"`]/g)) if (all.has(m[1])) names.add(m[1]);
  }
  return [...names].sort();
}
function inner(name) {
  const svg = fs.readFileSync(path.join(SRC, name + '.svg'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  return svg.slice(svg.indexOf('>', svg.indexOf('<svg')) + 1, svg.lastIndexOf('</svg>')).replace(/\s*\n\s*/g, '').trim();
}
function write(out, names) {
  const obj = Object.fromEntries(names.map(n => [n, inner(n)]));
  fs.writeFileSync(out, '// Gerado por scripts/build-icons.js a partir do Lucide (ISC). Não edite à mão.\nexport default ' + JSON.stringify(obj) + ';\n');
  console.log(path.relative(ROOT, out) + ': ' + names.length + ' ícones');
}
const R = path.join(ROOT, 'renderer');
write(path.join(R, 'js', 'icon-data.js'), used([...walk(R, ['phone', 'vendor', 'models']), path.join(R, 'index.html'), path.join(R, 'overlay.html')]));
write(path.join(R, 'phone', 'icon-data.js'), used(walk(path.join(R, 'phone'), [])));
