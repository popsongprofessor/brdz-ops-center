// Stages the built view as /workspace/brdz-robot-script/blocks/vans-block.NEXT.html (+ .diff against the live vans-block.html).
// The VP_URL / VP_KEY / "Before pasting" lines are copied from the previously staged file so the real URL and key are never typed or printed here.
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const dir = path.join(__dirname, '..'), blocks = '/workspace/brdz-robot-script/blocks';
const built = fs.readFileSync(path.join(dir, 'planning-vans-view.html'), 'utf8').split('\n'), prev = fs.readFileSync(path.join(blocks, 'vans-block.NEXT.html'), 'utf8').split('\n');
const re = /Before pasting|var VP_URL|var VP_KEY/;
const pl = prev.filter((l) => re.test(l)), bi = built.map((l, i) => re.test(l) ? i : -1).filter((i) => i >= 0);
if (pl.length !== bi.length || !pl.length) { console.error('placeholder lines do not match', pl.length, bi.length); process.exit(1); }
bi.forEach((i, k) => { built[i] = pl[k]; });
const out = path.join(blocks, 'vans-block.NEXT.html'); fs.writeFileSync(out, built.join('\n')); fs.chmodSync(out, 0o600);
try { execSync('diff -u vans-block.html vans-block.NEXT.html > vans-block.NEXT.diff', { cwd: blocks, stdio: 'ignore' }); } catch (e) { /* diff exits 1 when files differ */ }
console.log('staged', fs.statSync(out).size, 'bytes; placeholder lines kept:', pl.length);
