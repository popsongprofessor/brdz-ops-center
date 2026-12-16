#!/usr/bin/env node
/* Late POST DVIC run for the Love Letter, ONE command for the routine (Lucy, Dec 14 2026).
   node late-dvic-run.js DII5|DII4 [--rows-file tab.json] [--keep]      Run while the browser lock (job dvic-late-<ST>) is held.
   1. dvic-prep.js <ST> --no-serve   and   2. dvic-capture.js --stations <ST>   (the SAME read-only CDP capture the noon DVIC run uses),
      but with DVIC_RUNS and DVIC_DOWNLOADS pointed at a private temp folder, so the real runs/<date>/ files, the noon brief/manifest and the real
      Downloads captures are never touched or deleted.
   3. dvic-late.js <ST> --capture <temp capture>  -> prints POSTDVIC ... and the LETTERSTATS write plan (this script writes nothing to any sheet).
   4. Deletes the temp folder (the capture holds driver names) unless --keep. Never texts, never runs dvic-post.js, never clicks anything.
   Exit codes: 0 plan printed | 2 usage / nothing due (no-route day) | 3 LetterStats tab missing, or capture failed (see output) | 4 REFUSED (write nothing) | 5 Cortex sign-in needed | 1 error. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const DV = '/workspace/ops-center-build/dvic/pipeline', HERE = __dirname;
const a = process.argv.slice(2), st = a.find(x => /^DII[45]$/.test(x)), opt = k => { const i = a.indexOf('--' + k); return i < 0 ? '' : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : ''); };
if (!st) { console.error('usage: late-dvic-run.js DII5|DII4 [--rows-file tab.json] [--keep]'); process.exit(2); }
const L = require('/workspace/ops-center-build/late-rts/pipeline/onroad-lib.js');
if (!L.readLock()) { console.log('NO BROWSER LOCK HELD: take it first (browser-lock.js acquire --job dvic-late-' + st + '). Nothing done.'); process.exit(4); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lldvic-' + st + '-')), env = Object.assign({}, process.env, { DVIC_RUNS: path.join(dir, 'runs'), DVIC_DOWNLOADS: path.join(dir, 'dl') });
fs.mkdirSync(env.DVIC_DOWNLOADS, { recursive: true });
const run = (args, o) => cp.spawnSync('node', args, Object.assign({ env, encoding: 'utf8', maxBuffer: 1 << 26 }, o || {}));
let code = 1;
try {
  const p = run([path.join(DV, 'dvic-prep.js'), st, '--no-serve']);
  if (p.status !== 0) { console.log('PREP ' + (p.status === 2 ? 'NOTHING DUE' : 'FAILED') + ': ' + String(p.stdout || p.stderr).split('\n')[0]); code = p.status === 2 ? 2 : 3; throw 0; }
  const c = run([path.join(DV, 'dvic-capture.js'), '--stations', st, '--budget', '6']);
  const out = String(c.stdout || '').split('\n').filter(l => /^(CAPTURED|FAILED|SIGN-IN|FALLBACK)/.test(l.replace(/^\d\d:\d\d:\d\dZ /, ''))).join('\n'); if (out) console.log(out);
  const file = path.join(dir, 'dl', 'dvic-' + st + '-capture.json');
  if (c.status === 5 || /SIGNIN/.test(String(c.stdout))) { console.log('SIGN-IN NEEDED: Cortex showed a sign-in page. Write nothing.'); code = 5; throw 0; }
  if (c.status !== 0 || !fs.existsSync(file)) { console.log('CAPTURE FAILED for ' + st + '. Write nothing (no GUI fallback for the late run).'); code = 3; throw 0; }
  const d = run([path.join(HERE, 'dvic-late.js'), st, '--capture', file].concat(opt('rows-file') ? ['--rows-file', opt('rows-file')] : []));
  process.stdout.write(d.stdout || ''); if (d.stderr) process.stderr.write(d.stderr); code = d.status === null ? 1 : d.status;
} catch (e) { if (e !== 0) { console.error('late-dvic-run failed: ' + (e && e.message)); code = 1; } }
finally { if (!a.includes('--keep')) fs.rmSync(dir, { recursive: true, force: true }); else console.log('kept ' + dir); }
process.exit(code);
