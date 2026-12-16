#!/usr/bin/env node
/* Reminder compile, step 1: READ-ONLY Cortex capture over the shared box Chrome (DevTools port), under the shared browser lock.
     node pipeline/capture-reminders.js DII5|DII4 [--budget-min 12] [--no-phones] [--day YYYY-MM-DD]
   a) Opens its OWN tab on the Cortex routes page with pipeline/capture-sniffer.js + the Late RTS route opener (capture-onroad.js) injected
      before Cortex's code. Every CX route's detail view is opened from inside the app; nothing is clicked, saved or assigned.
   b) Opens its OWN tab on Administration > Associates with pipeline/associates-sniffer.js and keeps the personal phone ONLY for the
      primary driver of a route that has a reminder (pickup / first-leg-hub / store) or a CDF row (runs/<date>/cdf-<ST>.json, if present).
   Writes:  runs/<date>/capture-<ST>.json            (no phones)
            /home/box/pickup-cdf-private/phones-<ST>-<date>.json  (mode 600, full numbers, transient: deleted by cleanup.sh)
   Dec 14 2026: the Associates page ignores station=ALL and only requests DII5, so after the page loads the capture makes the same read-only GET for station ALL, DII4 and DII5
   (in-page, signed-in session; pipeline/associates-sniffer.js __prAssocLoad), merges by transporter id, and writes complete (true only when all three reads returned rows) and per-station counts
   into phones-<ST>-<date>.json and, best effort, into Pace Check's private day files.
   Prints only counts. Never prints a phone number. Exit 0 ok, 3 capture failed, 4 lock timeout, 5 Cortex sign-in needed. */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const L = require('./lib.js'), C = L.C;
const a = process.argv.slice(2), st = a[0];
const opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true); };
if (!C.STATIONS[st]) { console.error('usage: capture-reminders.js DII5|DII4'); process.exit(2); }
const SA = { DII5: 'ee398185-5f7b-4242-b63b-7defc3651b01', DII4: '010acaed-66b1-44e8-983f-2165ee4604e3' };
const CO = '46b0bb24-be3c-42d9-8fac-125a799bfdd8';
const ORIGIN = 'https://logistics.amazon.com';
const day = opt('day', L.today(st)), budgetMs = (+opt('budget-min', 12)) * 60000;
const LOCKJS = process.env.PR_LOCKJS || '/workspace/brdz-discord-efficiency/scripts/browser-lock.js';
const ONROAD = '/workspace/ops-center-build/late-rts/pipeline/capture-onroad.js';
const JOB = 'reminders-' + st;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...m) => console.log(new Date().toISOString().slice(11, 19) + 'Z', ...m);
const lock = (c, x) => cp.execFileSync('node', [LOCKJS, c, '--job', JOB].concat(x || []), { encoding: 'utf8' }).trim();
const signin = href => { try { const u = new URL(href); return u.host !== new URL(ORIGIN).host || /signin|\/ap\/|login/i.test(u.pathname); } catch (e) { return false; } };

(async () => {
  try { log(lock('acquire', ['--wait-min', '12'])); } catch (e) { log('LOCK TIMEOUT: another browser job held the lock for 12 min'); process.exit(4); }
  const CDP = require('/workspace/ops-center-build/cdp/cdp-lib.js');
  let br, tab, tab2, code = 0;
  try {
    br = await CDP.connect({});
    tab = await br.openTab();
    await tab.addInit('window.__lrNoDownload = true;\n' + fs.readFileSync(path.join(__dirname, 'capture-sniffer.js'), 'utf8') + '\n' + fs.readFileSync(ONROAD, 'utf8'));
    await tab.navigate(ORIGIN + '/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=' + day + '&serviceAreaId=' + SA[st]);
    const t0 = Date.now(); let s = null, lastDet = -1, lastProg = Date.now(), reloads = 0;
    for (;;) {
      await sleep(3000);
      try { lock('renew'); } catch (e) {}
      const href = await tab.url(); if (href && signin(href)) { log('SIGNIN NEEDED: Cortex is not signed in in the box Chrome'); code = 5; break; }
      try { const v = await tab.evaluate('window.__lrLiveState ? JSON.stringify(window.__lrLiveState()) : null', 8000); s = v ? JSON.parse(v) : null; } catch (e) { s = null; }
      if (s && s.details !== lastDet) { lastDet = s.details; lastProg = Date.now(); }
      if (s && s.routes > 0 && !s.running && s.cxTargets > 0) { if (s.missing.length && reloads < 1) { reloads++; await tab.evaluate('window.__lrLiveRetry && window.__lrLiveRetry()', 8000).catch(() => {}); continue; } break; }
      if (Date.now() - t0 > budgetMs) { log('budget reached'); break; }
      if (Date.now() - lastProg > 120000 && reloads < 2) { reloads++; log('no progress for 2 min; reload ' + reloads); await tab.reload().catch(() => {}); lastProg = Date.now(); }
    }
    const raw = await tab.evaluate('window.__prExport ? window.__prExport() : null', 30000).catch(() => null);
    await tab.evaluate('window.__lrLiveStop && window.__lrLiveStop(); window.__lrLiveCleanup && window.__lrLiveCleanup(); window.__prCleanup && window.__prCleanup(); "ok"', 8000).catch(() => {});
    await tab.close(); tab = null;
    if (code) return;
    const capd = raw ? JSON.parse(raw) : null;
    const cx = capd ? capd.routes.filter(r => /^CX/i.test(r.code)) : [];
    const withDetails = cx.filter(r => Array.isArray(r.stops));
    if (!withDetails.length) { log('CAPTURE FAILED: no CX route details were read (' + cx.length + ' CX routes listed)'); code = 3; return; }
    const out = { station: st, day, capturedAt: Date.now(), cxRoutes: cx.length, detailsRead: withDetails.length,
      missing: cx.filter(r => !Array.isArray(r.stops)).map(r => r.code),
      routes: withDetails.map(r => ({ code: r.code, tid: r.tid || null, driver: r.driver || '', stopsTotal: r.stopsTotal || 0, stops: r.stops, all: r.all || [] })) };
    const capFile = path.join(L.runDir(day), 'capture-' + st + '.json'); fs.writeFileSync(capFile, JSON.stringify(out));
    const flagged = out.routes.reduce((n, r) => n + r.stops.length, 0);
    log('CAPTURED ' + st + ': ' + out.detailsRead + '/' + out.cxRoutes + ' CX routes, ' + flagged + ' flagged stops' + (out.missing.length ? '; missing ' + out.missing.join(',') : '') + ' -> ' + capFile);
    if (opt('no-phones', false)) { log('phones skipped (--no-phones)'); return; }
    // which drivers need a phone: routes with a reminder stop or a CDF row
    const cdf = L.readJson(path.join(L.runDir(day), 'cdf-' + st + '.json'), { rows: [] });
    const needRoutes = new Set(out.routes.filter(r => r.stops.some(x => x.seq !== 1 && (x.pickup || x.hub || x.store))).map(r => r.code));
    (cdf.rows || []).forEach(c => needRoutes.add(c.route));
    const want = {}; out.routes.forEach(r => { if (needRoutes.has(r.code) && r.tid) want[r.tid] = 1; });
    tab2 = await br.openTab();
    await tab2.addInit('window.__prWant = ' + JSON.stringify(want) + ';\n' + fs.readFileSync(path.join(__dirname, 'associates-sniffer.js'), 'utf8'));
    await tab2.navigate(ORIGIN + '/workforce?pageId=da_console_associates&station=ALL&companyId=' + CO + '&tabId=da-console-associates-tab');
    let ph = null, assocSeen = false;
    for (let i = 0; i < 30; i++) { await sleep(2000); const href = await tab2.url(); if (href && signin(href)) { log('SIGNIN NEEDED (Associates)'); break; }
      const v = await tab2.evaluate('window.__prPhones ? window.__prPhones() : null', 8000).catch(() => null); if (v && JSON.parse(v).seen) { assocSeen = true; await sleep(2500); break; } }
    if (assocSeen) {   // Dec 14 2026 fix: per-station read-only GETs (ALL, DII4, DII5), merged by transporter id
      await tab2.evaluate('window.__prAssocLoad ? window.__prAssocLoad(' + JSON.stringify(CO) + ', ["ALL","DII4","DII5"]) : null', 90000).catch(() => {});
      try { ph = JSON.parse(await tab2.evaluate('window.__prPhones()', 8000)); } catch (e) { ph = null; }
    }
    let allPh = null; try { const v = await tab2.evaluate('window.__prAllPhones ? window.__prAllPhones() : null', 8000); allPh = v ? JSON.parse(v) : null; } catch (e) { allPh = null; }   // Pace Check v2: every associate (read before the in-tab cleanup)
    await tab2.evaluate('window.__prPhonesCleanup && window.__prPhonesCleanup()', 8000).catch(() => {});
    await tab2.close(); tab2 = null;
    if (!ph) { log('PHONES NOT READ: the Associates list did not load; texts will say "No phone on file"'); return; }
    const byTid = {}; let bad = 0; Object.keys(ph.phones).forEach(t => { const n = C.normalizePhone(ph.phones[t]); if (n) byTid[t] = n; else bad++; });
    const complete = ph.complete === true, stations = ph.stations || {};
    L.writePrivate('phones-' + st + '-' + day + '.json', { station: st, day, capturedAt: Date.now(), complete, stations, byTid });
    // Pace Check v2 (Dec 11 2026, Clifford approved): personal phones for ALL associates -> Moonwood's pace-check/sender/stash-phones.js personal <ST> <file>
    // -> /home/box/pace-check-private/personal-phones-<ST>-<day>.json ({station, day, updatedAt, byTid}; 0600, dir 0700; merged for the day).
    // Since Dec 14 2026 the list is read per station (ALL, DII4, DII5) because the page ignores station=ALL and requests only DII5; lookup is by transporter id.
    // The all-associates list goes to a 0600 temp file in the private folder that is deleted right after. Best effort; counts only in the output.
    // Skipped when a test redirected the reminders private folder (PR_PRIVATE) unless PC_PRIVATE is set, so tests never write the real folder.
    try {
      const PD = process.env.PC_PRIVATE || (process.env.PR_PRIVATE ? null : '/home/box/pace-check-private');
      if (!PD) { /* test isolation */ }
      else if (allPh && allPh.seen) {
        fs.mkdirSync(PD, { recursive: true, mode: 0o700 });
        const tf = path.join(PD, '.all-associates-' + st + '-' + day + '.tmp' + process.pid);
        try {
          fs.writeFileSync(tf, JSON.stringify({ byTid: allPh.all || {} }), { mode: 0o600 });
          const sr = cp.spawnSync('node', ['/workspace/ops-center-build/pace-check/sender/stash-phones.js', 'personal', st, tf], { encoding: 'utf8', timeout: 20000 });
          try { const pf = path.join(PD, 'personal-phones-' + st + '-' + day + '.json'); const pj = JSON.parse(fs.readFileSync(pf, 'utf8')); pj.complete = complete; pj.stations = stations; fs.writeFileSync(pf, JSON.stringify(pj), { mode: 0o600 }); } catch (e) {}   // completeness flag for Pace Check (best effort)
          log('PACE-CHECK ' + (String(sr.stdout || sr.stderr || '').trim().split('\n').pop() || ('stash-phones exit ' + sr.status)) + ' (' + allPh.rows + ' associate rows read)');
        } finally { try { fs.unlinkSync(tf); } catch (e) {} }
      } else log('PACE-CHECK PERSONAL PHONES ' + st + ': not updated (Associates list not read)');
    } catch (e) { log('PACE-CHECK PERSONAL PHONES ' + st + ': not updated (' + String(e.message).slice(0, 60) + ')'); }
    log('ASSOCIATES LIST ' + (complete ? 'COMPLETE (ALL, DII4 and DII5 read)' : 'INCOMPLETE (a station read failed; missing drivers may show as "No phone on file")') + ': DII4 ' + ((stations.DII4 || {}).associates || 0) + ' associates, DII5 ' + ((stations.DII5 || {}).associates || 0) + ' associates');
    log('PHONES ' + st + ': personal phone on file for ' + Object.keys(byTid).length + ' of ' + Object.keys(want).length + ' drivers who need a text' + (bad ? ' (' + bad + ' unusable numbers ignored)' : '') + ' (private file, mode 600)');
  } catch (e) { log('capture failed: ' + e.message); code = code || 3; }
  finally {
    try { if (tab) await tab.close(); } catch (e) {} try { if (tab2) await tab2.close(); } catch (e) {}
    try { if (br) br.ws.close(); } catch (e) {}
    try { log(lock('release')); } catch (e) { log('lock release failed: ' + e.message); }
    process.exitCode = code;
  }
})();
