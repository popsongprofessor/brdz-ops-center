// Builds the full /tools/vans page: the live ops.bigreddelivery.com wrapper (first 112 lines of the downloaded live file: body, station/scope script, comment header)
// + the staged Van Planning block with Puddleglum's two edits re-applied (data-scope view start; trailing scope script). VP_URL / VP_KEY / "Before pasting" lines are copied from the LIVE file.
// Usage: node test/stage-tools-vans.js [live-file]   -> /workspace/brdz-robot-script/blocks/tools-vans.NEXT.html (+ .diff with the key redacted)
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const live = process.argv[2] || '/workspace/van-lookback-1214/live/tools-vans.live.html', blocks = '/workspace/brdz-robot-script/blocks';
const L = fs.readFileSync(live, 'utf8').split('\n'), bi = L.findIndex((l) => /<div id="vp-root" hidden>/.test(l));
const wrapper = L.slice(0, bi), liveBlock = L.slice(bi);
let block = fs.readFileSync(path.join(blocks, 'vans-block.NEXT.html'), 'utf8').split('\n');
const nb = block.findIndex((l) => /<div id="vp-root" hidden>/.test(l)); block = block.slice(nb);
const re = /Before pasting|var VP_URL|var VP_KEY/, pl = liveBlock.filter((l) => re.test(l)), idx = block.map((l, i) => re.test(l) ? i : -1).filter((i) => i >= 0);
if (pl.length !== idx.length || !pl.length) { console.error('placeholder lines do not match', pl.length, idx.length); process.exit(1); }
idx.forEach((i, k) => { block[i] = pl[k]; });
let out = wrapper.concat(block).join('\n');
// Puddleglum's edit 1: the view starts in Both when the page was opened with scope=BOTH
const e1 = "  var view = null;", n1 = "  var view = document.documentElement.getAttribute('data-scope') === 'BOTH' ? 'BOTH' : null;";
if (out.split(e1).length !== 2) { console.error('edit 1 anchor not unique'); process.exit(1); } out = out.replace(e1, n1);
// edit 2: the trailing scope script (taken verbatim from the live file: everything after the block's last </script>)
const liveTxt = liveBlock.join('\n'), cut = liveTxt.lastIndexOf('\n<script>\n(function () {\n  var scope = document.documentElement'); if (cut < 0) { console.error('trailing script not found in live'); process.exit(1); }
const trailer = liveTxt.slice(cut); out = out.replace(/\s*$/, '') + '\n' + trailer.replace(/^\n/, '');
const f = path.join(blocks, 'tools-vans.NEXT.html'); fs.writeFileSync(f, out); fs.chmodSync(f, 0o600);
const red = (t) => t.replace(/(var VP_KEY\s*=\s*')[^']*/g, "$1REDACTED").replace(/(var VP_URL\s*=\s*')[^']*/g, "$1REDACTED");
fs.writeFileSync('/tmp/live.red', red(fs.readFileSync(live, 'utf8'))); fs.writeFileSync('/tmp/next.red', red(out));
try { execSync(`diff -u --label tools-vans.live.html --label tools-vans.NEXT.html /tmp/live.red /tmp/next.red > ${blocks}/tools-vans.NEXT.diff`, { stdio: 'ignore' }); } catch (e) {}
console.log('staged', f, fs.statSync(f).size, 'bytes');
