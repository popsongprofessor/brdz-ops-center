#!/usr/bin/env node
/* EDV on-demand CHARGE refresh, browser prep. FleetOS ONLY: no Slack download, no Cortex, no sign-out sheet.
   Run AFTER taking the shared browser lock:  node /workspace/brdz-discord-efficiency/scripts/browser-lock.js acquire --job edv-charge --wait-min 10  (background)
   node edv-charge-prep.js DII5 [DII4] [--no-serve] [--port N] [--date YYYY-MM-DD]
   One FleetOS read covers both stations (the tracker is filtered to the BRDZ fleet), so pass every station that needs it.
   Needs today's published row for each station (a charge refresh only replaces charge + recommend). A station with no row is skipped: that needs a FULL refresh.
   Serves ONLY the wrapped FleetOS collector on 127.0.0.1, writes runs/<date>/EDV-CHARGE-BRIEF.md + runs/<date>/charge-manifest.json
   (the morning edv-manifest.json is never touched). Result downloads as ~/Downloads/edv-fleetos-<n>.json.
   Exit 0 ok, 2 usage, 4 nothing to refresh (no row for any station). */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), net = require('net');
const R = require('./edv-refresh-lib.js'), E = R.E, L = R.L;
const a = process.argv.slice(2), stations = a.filter(x => /^DII[45]$/.test(x));
const opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true); };
const freePort = start => new Promise(res => { const t = p => { const s = net.createServer(); s.once('error', () => t(p + 1)); s.once('listening', () => s.close(() => res(p))); s.listen(p, '127.0.0.1'); }; t(start); });
const DL = "function __dl(o,n){var b=new Blob([typeof o==='string'?o:JSON.stringify(o)],{type:'application/json'});var u=URL.createObjectURL(b),x=document.createElement('a');x.href=u;x.download=n;document.body.appendChild(x);x.click();x.remove();setTimeout(function(){URL.revokeObjectURL(u)},5000);}\n";
const exprOf = src => src.replace(/\s*;?\s*$/, '');
function wrapFleetos() {
  const src = fs.readFileSync(path.join(__dirname, 'collect-fleetos.js'), 'utf8');
  return "/* EDV FleetOS page (charge refresh). Read-only. Downloads edv-fleetos-<n>.json */\n" + DL +
    "(async function(){var out=await (\n" + exprOf(src) + "\n);var o;try{o=JSON.parse(out)}catch(e){o={error:'not JSON'}}\n" +
    "__dl(out,'edv-fleetos-'+Date.now()+'.json');console.log('EDV FleetOS page DONE: '+(o&&o.error?('ERROR '+o.error):((o.rows||[]).length+' rows, showing '+o.showing))+' (file downloaded)');})();\n";
}
(async () => {
  if (!stations.length) { console.error('usage: edv-charge-prep.js DII5 [DII4] [--no-serve] [--port N]'); process.exit(2); }
  const now = L.nowMs(), date = opt('date') || E.etDate(now), dir = E.runDir(date), serve = path.join(dir, 'charge-serve');
  const ok = [], skipped = [];
  for (const st of stations) {
    const sdate = E.stDate(st, now), rows = await L.fetchTab(E.SHEET_ID, st), top = R.topRow(rows, sdate), snap = R.okSnap(top, st, sdate);
    if (snap && snap.charge && snap.charge.status === 'ok' && (snap.charge.vans || []).length) ok.push(st);
    else skipped.push(st + (snap ? ' (the morning build has no charge data to refresh)' : ' (no map row for today)'));
  }
  skipped.forEach(s => console.log('SKIPPED ' + s + ': needs a FULL refresh, not a charge refresh.'));
  if (!ok.length) { console.log('RESULT: NOTHING TO REFRESH (use the full refresh).'); process.exit(4); }
  fs.rmSync(serve, { recursive: true, force: true }); fs.mkdirSync(serve, { recursive: true });
  // old EDV FleetOS result files only (never the user's other downloads)
  try { fs.readdirSync(E.DOWNLOADS).filter(f => /^edv-fleetos-\d+( \(\d+\))?\.json$/.test(f)).forEach(f => fs.unlinkSync(path.join(E.DOWNLOADS, f))); } catch (e) {}
  fs.writeFileSync(path.join(serve, 'edv-fleetos.js'), wrapFleetos());
  const port = await freePort(+opt('port', 8821));
  let pid = null;
  if (!opt('no-serve')) {
    const child = cp.spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: serve, detached: true, stdio: 'ignore' }); child.unref(); pid = child.pid;
    for (let i = 0; i < 30; i++) { const up = await new Promise(r => { const q = net.connect(port, '127.0.0.1'); q.once('connect', () => { q.destroy(); r(true); }); q.once('error', () => r(false)); }); if (up) break; await new Promise(r => setTimeout(r, 100)); }
  }
  fs.writeFileSync(path.join(dir, 'charge-manifest.json'), JSON.stringify({ date, prepAt: now, port, pid, stations: ok }, null, 2));
  const U = 'http://127.0.0.1:' + port + '/edv-fleetos.js';
  const brief = '# Browser brief: EDV charge refresh, FleetOS ONLY (' + date + ', ' + L.clockTxt(now, 'America/New_York') + ' ET) — stations ' + ok.join(', ') + '\n' +
'Hard limit: 10 minutes. Read-only. This is the ONLY step: do NOT open Slack, Cortex, Discord or Squarespace, never send texts, never print or type a password.\n' +
'The result must be a FILE in /home/box/Downloads (edv-fleetos-<number>.json). ' + (opt('no-serve') ? '\n**DRY RUN: the 127.0.0.1 server was NOT started; run edv-charge-prep.js again without --no-serve before using this brief.**' : '') + '\n\n' +
'## 1. Rivian FleetOS: charge readings (about 3 min, limit 8)\n' +
'1. Open https://business.rivian.com/vehicles/tracker . If a sign-in page appears, sign in ONLY with the saved vault login 8168076 through the vault secure-fill (sign-in skill). Never type, read or show a password. A 2FA code or captcha: STOP, report "FLEETOS SIGN-IN NEEDS CLIFFORD" and finish the report (the earlier charge numbers stay on the map).\n' +
'2. Leave the "BRDZ - BIG RED LOGISTICS" fleet filters as they are. Set Rows per page = 100 and wait for "Showing N vehicles". Never start/stop charging or click anything else.\n' +
'3. Copy the script: open a new tab with ' + U + ' , click in the page, Ctrl+A, Ctrl+C, close that tab; back on the FleetOS tab open DevTools > Console (first time only type `allow pasting` + Enter), Ctrl+V, Enter. Wait for "EDV FleetOS page DONE: R rows, showing N" — a file edv-fleetos-<number>.json downloads.\n' +
'4. If N > 100, go to the next page and paste the same script again (one file per page). Every page is needed: the post step refuses a read that has far fewer vans than the morning build.\n\n' +
'## 2. Report\nThe DONE line(s) (counts only) and the files now in /home/box/Downloads that this brief created. Close the tabs you opened. Do nothing else.\n';
  const bf = path.join(dir, 'EDV-CHARGE-BRIEF.md'); fs.writeFileSync(bf, brief);
  console.log((pid ? 'server pid ' + pid + ' on 127.0.0.1:' + port : 'server NOT started (--no-serve); port would be ' + port) + '\nbrief: ' + bf + '\nstations: ' + ok.join(', ') + '\nexpect in ' + E.DOWNLOADS + ': edv-fleetos-<n>.json (one per FleetOS page)');
  console.log('then: ' + ok.map(s => 'node ' + path.join(__dirname, 'edv-charge-post.js') + ' ' + s).join(' ; '));
})().catch(e => { console.error('edv-charge-prep failed: ' + e.message); process.exit(1); });
