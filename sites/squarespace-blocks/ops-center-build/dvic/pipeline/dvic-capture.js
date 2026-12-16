#!/usr/bin/env node
/* DVIC automatic check, SCRIPT-DRIVEN capture (Dec 11 2026). Replaces the GUI browser subagent in step 2 of the DVIC routine when the box Chrome is up.
   Run AFTER dvic-prep.js (exit 0) while the browser lock (job dvic-check) is held:   node dvic-capture.js
   Per station (DII5 first) it opens its OWN tab in the shared box Chrome over the local DevTools port, injects dvic-capture-<ST>.js BEFORE the page's own code runs
   (no reload-then-paste race), waits for the capture to finish by itself (routes -> Fleet inspection-stats -> inspections/{VIN}, same-origin read-only GETs), reads the result back
   without a browser download and writes /home/box/Downloads/dvic-<ST>-capture.json exactly like the GUI path. It never clicks or types and closes only the tab it opened.
   Output: CAPTURED <ST> ...   |   FAILED <ST> <REASON>.   Exit 0 = every station has a file. Exit 3 = some FAILED that the GUI path may still try ("FALLBACK BRIEF: <file>", only those stations).
   Exit 4 = no browser lock held. Exit 5 = sign-in needed (no GUI fallback).   Flags: --stations DII5,DII4  --origin URL  --budget 6 (min per station)  --port N  --take-lock (tests)  --sweep-stale */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const D = require('./dvic-lib.js'), L = D.L;
const CDP = require('/workspace/ops-center-build/cdp/cdp-lib.js');
const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true); };
const ORIGIN = String(opt('origin', 'https://logistics.amazon.com')).replace(/\/$/, '');
const BUDGET_MS = (+opt('budget', 6)) * 60000, POLL_MS = +process.env.CDP_POLL_MS || 2000;
const NOROUTE_MS = +process.env.CDP_NOROUTE_MS || 35000, MAX_RELOADS = 2;
const log = (...m) => console.log(new Date().toISOString().slice(11, 19) + 'Z', ...m);
const sleep = ms => new Promise(r => setTimeout(r, ms));
function renewLock() { try { const l = L.readLock(); if (l && l.startedAt && String(l.job || '').match(/dvic/i)) { l.startedAt = L.nowMs(); const t = L.LOCK + '.tmp' + process.pid; fs.writeFileSync(t, JSON.stringify(l)); fs.renameSync(t, L.LOCK); } } catch (e) {} }

async function station(br, st, script, day) {
  const url = `${ORIGIN}/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=${day}&serviceAreaId=${D.ST[st].sa}`, fleetUrl = ORIGIN + '/fleet-management?navMenuVariant=external';
  const res = { station: st, result: 'FAILED', reason: 'UNKNOWN', reloads: 0 }, st0 = Date.now(), tab = await br.openTab();
  let lastLoad = st0, reloadsLeft = MAX_RELOADS, noHook = null, fleetTried = false, loadsSeen = 0;
  try {
    await tab.addInit('window.__dvicNoDownload = true;\n' + script);
    await tab.navigate(url);
    for (;;) {
      await sleep(POLL_MS); renewLock(); const now = Date.now();
      if (tab.crashed) { res.reason = 'PAGE_CRASH'; break; }
      if (now - st0 > BUDGET_MS) { res.reason = 'BUDGET'; break; }
      if (tab.loads !== loadsSeen) { loadsSeen = tab.loads; lastLoad = now; }
      const href = await tab.url(); let hu = null; try { hu = new URL(href); } catch (e) {}
      if (hu && /^https?:$/.test(hu.protocol) && (hu.host !== new URL(ORIGIN).host || /signin|\/ap\/|login/i.test(hu.pathname))) { res.reason = 'SIGNIN'; break; }
      if (href && /^chrome-error:/.test(href)) { if (reloadsLeft-- > 0) { res.reloads++; log(`${st}: page failed to load (network error); retry ${res.reloads}/${MAX_RELOADS}`); await sleep(3000); await tab.navigate(url).catch(() => {}); lastLoad = Date.now(); continue; } res.reason = 'NET_ERROR'; break; }
      let s = null; try { const v = await tab.evaluate('window.__dvicState ? JSON.stringify(window.__dvicState()) : null', 8000); s = v ? JSON.parse(v) : null; } catch (e) {}
      if (!s) { noHook = noHook || now; if (now - noHook > 15000) { try { await tab.evaluate(script, 15000); } catch (e) {} noHook = now; res.injectedLate = (res.injectedLate || 0) + 1; } continue; }
      noHook = null; res.routes = s.routes; res.vins = s.vins;
      if (s.done) { res.result = 'DONE'; break; }
      if (s.routes === 0 && now - lastLoad > NOROUTE_MS) {
        if (reloadsLeft-- > 0) { res.reloads++; log(`${st}: 0 routes ${Math.round((now - lastLoad) / 1000)} s after load; reload ${res.reloads}/${MAX_RELOADS} (hook pre-installed, no paste race)`); await tab.reload(); lastLoad = Date.now(); continue; }
        res.reason = 'NOROUTES'; break;
      }
      if (s.waitingFleet && !fleetTried && !/\/fleet-management/.test(s.page)) { fleetTried = true; log(`${st}: inspection-stats not available on the routes page; opening Fleet in the same tab (routes are kept in the tab's session storage)`); await tab.navigate(fleetUrl).catch(() => {}); lastLoad = Date.now(); continue; }
    }
    let json = null; try { json = await tab.evaluate('window.__dvicExport ? window.__dvicExport() : null', 30000); } catch (e) {}
    res.secs = Math.round((Date.now() - st0) / 1000);
    if (json) {
      const o = JSON.parse(json); res.routes = (o.routes || []).length; res.vans = Object.keys(o.inspectionsByVin || {}).length; res.hasStats = !!o.inspectionStats;
      if (!res.routes) { res.result = 'FAILED'; res.reason = 'NOROUTES'; }
      else if (!res.hasStats) { res.result = 'FAILED'; res.reason = 'NO_INSPECTION_STATS'; }
      else { fs.mkdirSync(D.DOWNLOADS, { recursive: true }); const f = path.join(D.DOWNLOADS, `dvic-${st}-capture.json`), tmp = f + '.tmp'; fs.writeFileSync(tmp, json); fs.renameSync(tmp, f); res.result = 'CAPTURED'; res.reason = null; }
    } else if (res.result === 'DONE') { res.result = 'FAILED'; res.reason = 'NO_EXPORT'; }
  } catch (e) { res.reason = res.reason === 'UNKNOWN' ? 'EXCEPTION:' + String(e.message).slice(0, 80) : res.reason; }
  finally { await tab.close(); }
  if (res.result !== 'CAPTURED' && res.result !== 'FAILED') res.result = 'FAILED';
  return res;
}

(async () => {
  const t0 = Date.now(), now = L.nowMs(), etDate = L.parts(now, 'America/New_York').date, dir = D.runDir(etDate);
  const mf = path.join(dir, 'dvic-manifest.json'); if (!fs.existsSync(mf)) { console.log('NO MANIFEST: run dvic-prep.js first. Nothing done.'); process.exit(4); }
  const M = JSON.parse(fs.readFileSync(mf, 'utf8')); let tookLock = false;
  const lk = L.readLock();
  if (!lk) {
    if (!opt('take-lock')) { console.log('NO BROWSER LOCK HELD: take it first (browser-lock.js acquire --job dvic-check). Nothing done.'); process.exit(4); }
    const r = cp.spawnSync('node', ['/workspace/brdz-discord-efficiency/scripts/browser-lock.js', 'acquire', '--job', 'dvic-cdp-test', '--wait-min', '1'], { encoding: 'utf8' });
    if (r.status !== 0) { console.log('could not take the browser lock'); process.exit(4); } tookLock = true;
  }
  const stations = String(opt('stations', (M.stations || []).join(','))).split(',').filter(s => D.ST[s]);
  const results = []; let br = null;
  try {
    try { br = await CDP.connect({ port: opt('port', 0) ? +opt('port') : undefined }); }
    catch (e) { if (e.code === 'NO_BROWSER') { log('NO BROWSER: ' + e.message); stations.forEach(s => results.push({ station: s, result: 'FAILED', reason: 'NO_BROWSER' })); } else throw e; }
    if (br) {
      log('connected to the box Chrome (' + br.version + ', debug port ' + br.port + '); stations: ' + stations.join(', '));
      if (opt('sweep-stale')) { const c = await CDP.sweepStale(br); if (c.length) log('closed ' + c.length + ' stale tab(s): ' + c.join(',')); }
      for (const st of stations) {
        const sp = path.join(dir, 'serve', `dvic-capture-${st}.js`);
        if (!fs.existsSync(sp)) { results.push({ station: st, result: 'FAILED', reason: 'NO_SCRIPT' }); continue; }
        log(`${st}: opening Cortex routes in a new tab with the capture script pre-installed`);
        let r; try { r = await station(br, st, fs.readFileSync(sp, 'utf8'), D.stDate(st, L.nowMs())); } catch (e) { r = { station: st, result: 'FAILED', reason: 'EXCEPTION:' + String(e.message).slice(0, 80) }; }
        results.push(r);
      }
    }
  } finally { if (br) await br.close(); }
  const failed = [];
  for (const r of results) {
    if (r.result === 'CAPTURED') console.log(`CAPTURED ${r.station} ${r.routes} routes, ${r.vans} pre-trip vans in ${r.secs}s; reloads ${r.reloads}`);
    else { console.log(`FAILED ${r.station} ${r.reason}${r.routes ? ` (routes ${r.routes})` : ''}`); failed.push(r); }
    try { fs.appendFileSync(path.join(dir, 'dvic-log.jsonl'), JSON.stringify({ at: new Date().toISOString(), event: 'cdp-capture', station: r.station, result: r.result.toLowerCase(), reason: r.reason || null, routes: r.routes, vans: r.vans, secs: r.secs, reloads: r.reloads, injectedLate: r.injectedLate || 0 }) + '\n'); } catch (e) {}
  }
  renewLock();
  let code = 0; const needGui = failed.filter(r => r.reason !== 'SIGNIN');
  if (needGui.length) {
    const bf = path.join(dir, 'DVIC-BRIEF.md');   // the full brief written by dvic-prep (the GUI path), reduced to the failed stations
    let txt = fs.existsSync(bf) ? fs.readFileSync(bf, 'utf8') : '';
    const keep = new Set(needGui.map(r => r.station)); const parts = txt.split(/\n(?=## \d+\. )/);
    const head = parts[0], blocks = parts.slice(1).filter(b => { const m = b.match(/^## \d+\. (DII[45])\b/); return m && keep.has(m[1]); });
    const out = path.join(dir, 'DVIC-BRIEF-fallback.md'); fs.writeFileSync(out, head + '\n' + blocks.map((b, i) => b.replace(/^## \d+\./, '## ' + (i + 1) + '.')).join('\n') + '\n## ' + (blocks.length + 1) + '. Report\nPer station: the "DVIC capture complete" line (counts only) or what failed. Close the tabs you opened. Do nothing else.\n');
    console.log('FALLBACK BRIEF: ' + out + '   (stations: ' + needGui.map(r => r.station).join(', ') + ')'); code = 3;
  }
  if (failed.some(r => r.reason === 'SIGNIN')) { console.log('SIGN-IN NEEDED: Cortex showed a sign-in page. No GUI fallback; write a --fail Status row ("Cortex sign-in needed").'); code = needGui.length ? 3 : 5; }
  if (tookLock) cp.spawnSync('node', ['/workspace/brdz-discord-efficiency/scripts/browser-lock.js', 'release', '--job', 'dvic-cdp-test']);
  process.exit(code);
})().catch(e => { console.error('dvic-capture failed: ' + e.message); process.exit(1); });
