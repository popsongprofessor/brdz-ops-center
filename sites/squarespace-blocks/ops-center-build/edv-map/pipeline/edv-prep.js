#!/usr/bin/env node
/* EDV morning map, browser prep (modeled on brdz-discord-efficiency/scripts/pre-prep.js).
   Run AFTER taking the browser lock. Serves ONLY the wrapped collector scripts on 127.0.0.1 and writes one browser brief.
   Every browser result downloads as a file into ~/Downloads (edv-routes-<ST>.json, edv-cortex-vehicles.json, edv-fleetos-<n>.json, the Slack xlsx files).

   node edv-prep.js --file "DII5=F0CQH82JL3G|BRDZ_Sendout_2026-12-08.xlsx|2026-12-08T08:55:33-05:00" \
                    --file "DII4=F0CQED43AVB|BRDZ Wave Sheets 12-08-26.xlsx|2026-12-08T09:31:44-05:00" [--file ...more DII4 candidates]
                    [--routes auto|capture|none] [--no-charge] [--no-serve] [--date YYYY-MM-DD]
   --routes auto (default): a station uses today's Late RTS pre snapshot for route centers when one exists, else the brief captures them.
   --no-serve: write the brief and serve folder but do NOT start the server (dry run; the brief shows the port it would use).
   Writes runs/<date>/edv-manifest.json (post reads it) and runs/<date>/EDV-BRIEF.md. Exit 0 ok, 2 usage. */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), net = require('net');
const E = require('./edv-lib.js'), L = E.L;
const a = process.argv.slice(2);
const all = k => a.reduce((o, x, i) => (x === '--' + k && a[i + 1] ? o.concat(a[i + 1]) : o), []);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true); };
const freePort = start => new Promise(res => { const t = p => { const s = net.createServer(); s.once('error', () => t(p + 1)); s.once('listening', () => s.close(() => res(p))); s.listen(p, '127.0.0.1'); }; t(start); });
const DL = "function __dl(o,n){var b=new Blob([typeof o==='string'?o:JSON.stringify(o)],{type:'application/json'});var u=URL.createObjectURL(b),x=document.createElement('a');x.href=u;x.download=n;document.body.appendChild(x);x.click();x.remove();setTimeout(function(){URL.revokeObjectURL(u)},5000);}\n";
function exprOf(src) { return src.replace(/\s*;?\s*$/, ''); }   // collector files are one IIFE expression (+ leading comment)
function wrapRoutes(st) {
  const hook = fs.readFileSync(path.join(__dirname, 'collect-cortex-routes.js'), 'utf8');
  return `/* EDV ${st} route centers. Paste in the Cortex routes tab right after reloading it. Read-only. Downloads edv-routes-${st}.json */\n` + DL +
    `window.__edvHooked=false;window.__edvRoutes=null;\nconsole.log('EDV ${st} routes: hook', ${exprOf(hook)});\n` +
    `(async function(){var last=-1,same=0;for(var i=0;i<90;i++){await new Promise(function(r){setTimeout(r,1000)});var n=(window.__edvRoutes||[]).length;if(n&&n===last){same++;}else{same=0;}last=n;if(n&&same>=10)break;if(i%10===9)console.log('EDV ${st} routes: '+n+' so far');}\n` +
    `var rs=window.__edvRoutes||[];if(!rs.length){console.log('EDV ${st} routes: STILL NO ROUTES after 90 s (reload and paste again)');return;}\n` +
    `__dl({station:'${st}',url:location.href,readAt:window.__edvRoutesReadAt,diag:window.__edvDiag,routes:rs},'edv-routes-${st}.json');console.log('EDV ${st} routes DONE: '+rs.length+' BRDZ routes, downloaded edv-routes-${st}.json');})();\n`;
}
function wrapPlain(file, outName, label) {
  const src = fs.readFileSync(path.join(__dirname, file), 'utf8');
  return `/* EDV ${label}. Read-only. Downloads ${outName} */\n` + DL +
    `(async function(){var out=await (\n${exprOf(src)}\n);var o;try{o=JSON.parse(out)}catch(e){o={error:'not JSON'}}\n` +
    `__dl(out,${outName.includes('<n>') ? `'${outName.replace('<n>', "'+Date.now()+'")}'` : `'${outName}'`});console.log('EDV ${label} DONE: '+(o&&o.error?('ERROR '+o.error):(Array.isArray(o)?o.length+' vans':((o.rows||[]).length+' rows, showing '+o.showing)))+' (file downloaded)');})();\n`;
}
(async () => {
  const now = L.nowMs(), date = opt('date') || E.etDate(now);
  const files = all('file').map(s => { const m = s.match(/^(DII[45])=([A-Z0-9]+)\|([^|]+)\|(.+)$/); if (!m) { console.error('bad --file ' + s); process.exit(2); } return { station: m[1], fileId: m[2], name: m[3].trim(), postedAt: m[4].trim() }; });
  if (!files.length) { console.error('usage: edv-prep.js --file "DII5=<fileId>|<name>|<postedAtISO>" [--file ...] [--routes auto|capture|none] [--no-charge] [--no-serve]'); process.exit(2); }
  const stations = ['DII5', 'DII4'].filter(s => files.some(f => f.station === s));
  const dir = E.runDir(date), serve = path.join(dir, 'serve'); fs.rmSync(serve, { recursive: true, force: true }); fs.mkdirSync(serve, { recursive: true });
  const routesMode = opt('routes', 'auto'), charge = !opt('no-charge');
  const routeSrc = {};
  for (const st of stations) {
    const snapF = path.join(E.PRE_SNAP_DIR, `snap-${st}-${E.stDate(st, now)}-pre.json`);
    let used = false;
    if (routesMode === 'auto' && fs.existsSync(snapF)) {
      try { const s = E.readJson(snapF); const rs = (s.routes || []).filter(r => r.code && isFinite(r.lat) && isFinite(r.lng)).map(r => ({ code: String(r.code), svc: String(r.svc || ''), lat: +r.lat, lng: +r.lng }));
        if (s.status === 'ok' && s.date === E.stDate(st, now) && rs.length >= 5) { fs.writeFileSync(path.join(dir, `edv-routes-${st}.json`), JSON.stringify({ station: st, readAt: new Date(s.pulledAt).toISOString(), source: 'late-rts pre snapshot', routes: rs })); routeSrc[st] = 'pre-snapshot'; used = true; } } catch (e) {}
    }
    if (!used) routeSrc[st] = routesMode === 'none' ? 'none' : 'capture';
  }
  // old EDV result files only (never the user's other downloads)
  try { fs.readdirSync(E.DOWNLOADS).filter(f => /^edv-(routes-DII[45]|cortex-vehicles|fleetos-\d+)( \(\d+\))?\.json$/.test(f)).forEach(f => fs.unlinkSync(path.join(E.DOWNLOADS, f))); } catch (e) {}
  const served = [];
  stations.filter(s => routeSrc[s] === 'capture').forEach(st => { fs.writeFileSync(path.join(serve, `edv-routes-${st}.js`), wrapRoutes(st)); served.push(`edv-routes-${st}.js`); });
  if (charge) {
    fs.writeFileSync(path.join(serve, 'edv-vehicles.js'), wrapPlain('collect-cortex-vehicles.js', 'edv-cortex-vehicles.json', 'Cortex vehicles')); served.push('edv-vehicles.js');
    fs.writeFileSync(path.join(serve, 'edv-fleetos.js'), wrapPlain('collect-fleetos.js', 'edv-fleetos-<n>.json', 'FleetOS page')); served.push('edv-fleetos.js');
  }
  const port = await freePort(+opt('port', 8801));
  let pid = null;
  if (!opt('no-serve')) {
    const child = cp.spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: serve, detached: true, stdio: 'ignore' }); child.unref(); pid = child.pid;
    for (let i = 0; i < 30; i++) { const ok = await new Promise(r => { const q = net.connect(port, '127.0.0.1'); q.once('connect', () => { q.destroy(); r(true); }); q.once('error', () => r(false)); }); if (ok) break; await new Promise(r => setTimeout(r, 100)); }
  }
  const manifest = { date, prepAt: now, port, pid, served, routes: routeSrc, charge, files };
  fs.writeFileSync(path.join(dir, 'edv-manifest.json'), JSON.stringify(manifest, null, 2));
  const U = f => `http://127.0.0.1:${port}/${f}`;
  const paste = f => `open a new tab with ${U(f)} , click in the page, Ctrl+A, Ctrl+C, close that tab; back on the working tab open DevTools > Console (first time only type \`allow pasting\` + Enter), Ctrl+V, Enter`;
  let n = 0; const steps = [];
  steps.push(`## ${++n}. Slack: download the miles file(s) (about 3 min)
Slack web (app.slack.com, BRDZ workspace, already signed in). READ ONLY: never type, reply, react or click anything except the file's Download.
${files.map(f => `- ${E.CHANNEL[f.station].name}: the message posted ${L.clockTxt(Date.parse(f.postedAt), 'America/New_York')} ET with the file **${f.name}** (Slack file id ${f.fileId}). Hover the file > Download (or the ⋮ menu > Download). If two files have this same name, download THIS one (posted ${L.clockTxt(Date.parse(f.postedAt), 'America/New_York')} ET).`).join('\n')}
Each lands in /home/box/Downloads under its own name (a " (1)" suffix is fine). If Slack shows a sign-in page: STOP and report "SLACK SIGN-IN".`);
  stations.filter(s => routeSrc[s] === 'capture').forEach(st => steps.push(`## ${++n}. Cortex: ${st} route centers (about 2 min, limit 4)
Read-only on Cortex: never click Save, Assign, Unassign, Edit or Delete.
1. Open exactly: https://logistics.amazon.com/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=${E.stDate(st, now)}&serviceAreaId=${E.SA[st]}
   Confirm the header shows ${st === 'DII4' ? 'DII4 - Crown Point' : 'DII5'}. A login page = STOP, report "CORTEX SIGN-IN".
2. Copy the script: ${paste(`edv-routes-${st}.js`).replace('back on the working tab open', 'then on the Cortex tab open')}. Do it right after RELOADING the Cortex page (the hook must be in place before the routes load).
3. Wait for "EDV ${st} routes DONE: N BRDZ routes" (up to 90 s). edv-routes-${st}.json downloads by itself. "STILL NO ROUTES": reload and paste once more, then move on and report.`));
  if (charge) {
    steps.push(`## ${++n}. Cortex Fleet: van list (about 1 min)
1. Open https://logistics.amazon.com/fleet-management?navMenuVariant=external (read only).
2. ${paste('edv-vehicles.js')}.
3. Wait for "EDV Cortex vehicles DONE: N vans". edv-cortex-vehicles.json downloads by itself. An ERROR line: report it and continue.`);
    steps.push(`## ${++n}. Rivian FleetOS: charge readings (about 5 min, limit 8)
1. Open https://business.rivian.com/vehicles/tracker . If a sign-in page appears, sign in ONLY with the saved vault login 8168076 through the vault secure-fill (sign-in skill). Never type, read or show a password. A 2FA code or captcha: STOP this step, report "FLEETOS SIGN-IN NEEDS CLIFFORD", and finish the brief (the map still publishes without charge).
2. Leave the "BRDZ - BIG RED LOGISTICS" fleet filters as they are. Set Rows per page = 100 and wait for "Showing N vehicles". Never start/stop charging or click anything else.
3. ${paste('edv-fleetos.js')}. Wait for "EDV FleetOS page DONE: R rows, showing N" — a file edv-fleetos-<number>.json downloads.
4. If N > 100, go to the next page and paste the same script again (one file per page).`);
  }
  steps.push(`## ${++n}. Report
For each step: done / failed + the DONE line (counts only). List the files now in /home/box/Downloads that this brief created. Close the tabs you opened. Do nothing else.`);
  const brief = `# Browser brief: EDV morning map inputs (${date}, ${L.clockTxt(now, 'America/New_York')} ET) — stations ${stations.join(', ')}
Hard limit: 25 minutes for the whole brief. Read-only everywhere. Never post, reply or react in Slack (the Amazon channels are read-only), never touch Discord or Squarespace, never send texts, never print or type a password.
Every result must be a FILE in /home/box/Downloads. ${opt('no-serve') ? '\n**DRY RUN: the 127.0.0.1 server was NOT started; run edv-prep.js again without --no-serve before using this brief.**' : ''}
Route centers: ${stations.map(s => s + ' = ' + (routeSrc[s] === 'pre-snapshot' ? 'already on the box (today\'s Late RTS pre snapshot), no browser step' : routeSrc[s])).join('; ')}.

${steps.join('\n\n')}
`;
  const bf = path.join(dir, 'EDV-BRIEF.md'); fs.writeFileSync(bf, brief);
  console.log(`${pid ? 'server pid ' + pid + ' on 127.0.0.1:' + port : 'server NOT started (--no-serve); port would be ' + port}\nbrief: ${bf}\nmanifest: ${path.join(dir, 'edv-manifest.json')}\nroutes: ${JSON.stringify(routeSrc)}\nexpect in ${E.DOWNLOADS}: ${files.map(f => f.name).concat(stations.filter(s => routeSrc[s] === 'capture').map(s => `edv-routes-${s}.json`), charge ? ['edv-cortex-vehicles.json', 'edv-fleetos-<n>.json'] : []).join(', ')}\nthen: node ${path.join(__dirname, 'edv-post.js')} DII5 (and DII4)`);
})().catch(e => { console.error('edv-prep failed: ' + e.message); process.exit(1); });
