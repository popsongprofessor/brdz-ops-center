#!/usr/bin/env node
/* DVIC automatic check, browser prep. Run AFTER taking the browser lock (job dvic-check).
   node dvic-prep.js --auto | DII5 [DII4] [--no-serve] [--port N]
   --auto picks the stations whose automatic-check window (DII5 10:30 AM-12:30 PM ET, DII4 11:30 AM-1:30 PM CT) contains now.
   Builds today's capture script per station from capture-dvic.template.js (station + station-local date filled in; nothing hard-coded),
   serves ONLY those scripts on 127.0.0.1, deletes old dvic-<ST>-capture*.json from Downloads, writes runs/<ET date>/DVIC-BRIEF.md + dvic-manifest.json.
   Exit 0 ready, 2 nothing due (no station in window, or a no-route day: release the lock and end quietly). */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), net = require('net');
const D = require('./dvic-lib.js'), L = D.L;
const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true); };
const freePort = start => new Promise(res => { const t = p => { const s = net.createServer(); s.once('error', () => t(p + 1)); s.once('listening', () => s.close(() => res(p))); s.listen(p, '127.0.0.1'); }; t(start); });
(async () => {
  const now = L.nowMs(), etDate = L.parts(now, 'America/New_York').date;
  let stations = a.filter(x => /^DII[45]$/.test(x));
  if (opt('auto')) stations = ['DII5', 'DII4'].filter(s => D.inWindow(s, now));
  if (!stations.length) { console.log('NOTHING DUE: no station is in its automatic DVIC window right now (' + L.clockTxt(now, 'America/New_York') + ' ET).'); process.exit(2); }
  const nr = L.noRouteDay(etDate); if (nr) { console.log('NOTHING DUE: no routes today (' + nr + ').'); process.exit(2); }
  const dir = D.runDir(etDate), serve = path.join(dir, 'serve'); fs.rmSync(serve, { recursive: true, force: true }); fs.mkdirSync(serve, { recursive: true });
  const tpl = fs.readFileSync(path.join(__dirname, 'capture-dvic.template.js'), 'utf8');
  stations.forEach(st => {
    const s = D.ST[st], day = D.stDate(st, now);
    const js = tpl.split('__STATION__').join(st).split('__SA__').join(s.sa).split('__TZ__').join(s.tz).split('__DAY__').join(day).split('__ZONE__').join(s.zone);
    if (/__[A-Z]+__/.test(js.replace(/__dvic\w*/g, ''))) throw new Error('template placeholder left unfilled');
    fs.writeFileSync(path.join(serve, `dvic-capture-${st}.js`), js);
    try { D.captures(st, 0).forEach(x => fs.unlinkSync(x.f)); } catch (e) {}   // old captures hold driver names
  });
  const port = await freePort(+opt('port', 8811)); let pid = null;
  if (!opt('no-serve')) {
    const child = cp.spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: serve, detached: true, stdio: 'ignore' }); child.unref(); pid = child.pid;
    for (let i = 0; i < 30; i++) { const ok = await new Promise(r => { const q = net.connect(port, '127.0.0.1'); q.once('connect', () => { q.destroy(); r(true); }); q.once('error', () => r(false)); }); if (ok) break; await new Promise(r => setTimeout(r, 100)); }
  }
  fs.writeFileSync(path.join(dir, 'dvic-manifest.json'), JSON.stringify({ prepAt: now, stations, port, pid }, null, 2));
  const block = (st, n) => { const s = D.ST[st], day = D.stDate(st, now); return `## ${n}. ${st} (limit 8 minutes)
1. Open exactly: https://logistics.amazon.com/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=${day}&serviceAreaId=${s.sa}
   Confirm the header shows ${s.header}. A login page, account picker or captcha = STOP, report "CORTEX SIGN-IN" (never type a password).
2. New tab: http://127.0.0.1:${port}/dvic-capture-${st}.js — click in the page, Ctrl+A, Ctrl+C, close the tab.
3. On the Cortex tab open DevTools > Console (first time only type \`allow pasting\` + Enter). RELOAD the Cortex page, then immediately Ctrl+V + Enter (a late paste misses the routes).
4. Wait (20 s to about 3 min): "DVIC hook installed", a rising route count, "DVIC fleet: fetching inspections i/N", then
   "DVIC capture complete: downloaded dvic-${st}-capture.json (N routes, M pre-trip vans)" and "clean". The file lands in /home/box/Downloads.
5. Routes stay at 0 for ~25 s: reload and paste again once. If the console says to open Fleet, open https://logistics.amazon.com/fleet-management?navMenuVariant=external, paste the same script again, and wait for the download + "clean".`; };
  const brief = `# Browser brief: DVIC automatic check (${etDate}, ${L.clockTxt(now, 'America/New_York')} ET) — ${stations.join(', ')}
Read-only on Cortex: never click Save, Submit, Assign, Unassign, Edit, Delete or Ground. Do not send texts, do not open Google Messages, Slack, Discord or Squarespace. Hard limit for the whole brief: ${8 * stations.length + 2} minutes.${opt('no-serve') ? '\n**DRY RUN: the 127.0.0.1 server was NOT started.**' : ''}

${stations.map((s, i) => block(s, i + 1)).join('\n\n')}

## ${stations.length + 1}. Report
Per station: the "DVIC capture complete" line (counts only) or what failed. Close the tabs you opened. Do nothing else.
`;
  const bf = path.join(dir, 'DVIC-BRIEF.md'); fs.writeFileSync(bf, brief);
  console.log(`STATIONS: ${stations.join(' ')}\n${pid ? 'server pid ' + pid + ' on 127.0.0.1:' + port : 'server NOT started (--no-serve); port would be ' + port}\nbrief: ${bf}\nexpect: ${stations.map(s => path.join(D.DOWNLOADS, `dvic-${s}-capture.json`)).join(', ')}\nthen: node ${path.join(__dirname, 'dvic-post.js')} <ST> for each station`);
})().catch(e => { console.error('dvic-prep failed: ' + e.message); process.exit(1); });
