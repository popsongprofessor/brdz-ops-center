// Builds planning-vans-view.html (the Squarespace Code Block) from src/: engine + embedded defaults snapshot.
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..');
const tpl = fs.readFileSync(path.join(dir, 'src/view-template.html'), 'utf8');
const engine = fs.readFileSync(path.join(dir, 'src/engine.js'), 'utf8');
const defs = JSON.stringify(JSON.parse(fs.readFileSync(path.join(dir, 'src/defaults.json'), 'utf8')));
const out = tpl.replace('/*@@ENGINE@@*/', () => engine).replace('/*@@DEFAULTS@@*/null', () => defs);
fs.writeFileSync(path.join(dir, 'planning-vans-view.html'), out);
console.log('planning-vans-view.html written', out.length, 'bytes');
