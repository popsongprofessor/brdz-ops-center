#!/usr/bin/env node
/* Night Roster step 1: READ-ONLY Cortex capture over the shared box Chrome (DevTools port), under the shared browser lock.
     node pipeline/capture-roster.js DII5|DII4 [--day YYYY-MM-DD (the day being rostered; default = tomorrow, station time)] [--budget-min 6]
   Opens its OWN tab on Scheduling > Calendar (week view) for the rostered day, then the week before it, with pipeline/capture-sniffer.js
   injected before Cortex's code. It only listens to the page's own responses (rosters, work-buckets, shift list). Nothing is clicked,
   saved, assigned or published. Emails, phones and employee ids are dropped inside the page.
   Writes runs/<day>/cortex-<ST>.json (names, shifts, work blocks, block counts; box only). Prints counts only.
   Exit 0 ok, 3 capture failed, 4 lock timeout, 5 Cortex sign-in needed. */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const L = require('./lib.js');
const a = process.argv.slice(2), st = a[0];
const opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true); };
if (!L.STATIONS[st]) { console.error('usage: capture-roster.js DII5|DII4'); process.exit(2); }
const day = opt('day', L.tomorrow(st)), budgetMs = (+opt('budget-min', 6)) * 60000;
const ORIGIN = 'https://logistics.amazon.com';
const LOCKJS = process.env.NR_LOCKJS || '/workspace/brdz-discord-efficiency/scripts/browser-lock.js';
const JOB = 'night-roster-' + st;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...m) => console.log(new Date().toISOString().slice(11, 19) + 'Z', ...m);
const lock = (c, x) => cp.execFileSync('node', [LOCKJS, c, '--job', JOB].concat(x || []), { encoding: 'utf8' }).trim();
const signin = href => { try { const u = new URL(href); return u.host !== new URL(ORIGIN).host || /signin|\/ap\/|login/i.test(u.pathname); } catch (e) { return false; } };
const weekUrl = d => ORIGIN + '/scheduling/calendar-view/week?date=' + d + '&serviceAreaId=' + L.STATIONS[st].sa;

(async () => {
  try { log(lock('acquire', ['--wait-min', '12'])); } catch (e) { log('LOCK TIMEOUT: another browser job held the lock for 12 min'); process.exit(4); }
  const CDP = require('/workspace/ops-center-build/cdp/cdp-lib.js');
  let br, tab, code = 0;
  try {
    br = await CDP.connect({});
    tab = await br.openTab();
    await tab.addInit(fs.readFileSync(path.join(__dirname, 'capture-sniffer.js'), 'utf8'));
    const t0 = Date.now(); let s = null;
    const waitFor = async (ok, label) => {
      for (;;) {
        await sleep(2500);
        const href = await tab.url(); if (href && signin(href)) { log('SIGNIN NEEDED: Cortex is not signed in in the box Chrome'); code = 5; return false; }
        try { const v = await tab.evaluate('window.__nrState ? window.__nrState() : null', 8000); s = v ? JSON.parse(v) : null; } catch (e) { s = null; }
        if (s && ok(s)) return true;
        if (Date.now() - t0 > budgetMs) { log('budget reached waiting for ' + label); return false; }
      }
    };
    // Each navigation starts a fresh page (and a fresh sniffer), so read each week back before moving on and merge here.
    const grab = async () => { const v = await tab.evaluate('window.__nrExport ? window.__nrExport() : null', 30000).catch(() => null); await tab.evaluate('window.__nrCleanup && window.__nrCleanup()', 8000).catch(() => {}); return v ? JSON.parse(v) : null; };
    const merged = { people: {}, buckets: {}, shiftDefs: {}, weeks: {} };
    const merge = c => { if (!c) return; Object.assign(merged.weeks, c.weeks); Object.assign(merged.shiftDefs, c.shiftDefs); Object.keys(c.buckets).forEach(k => { if (!merged.buckets[k]) merged.buckets[k] = c.buckets[k]; });
      Object.values(c.people).forEach(p => { const m = merged.people[p.id]; if (!m) merged.people[p.id] = p; else { Object.assign(m.shifts, p.shifts); Object.assign(m.res, p.res); } }); };
    // 1) the rostered day's week (roster + work buckets for the day)
    await tab.navigate(weekUrl(day));
    let ok = await waitFor(x => x.rosterHits >= 1 && x.bucketDays.indexOf(day) >= 0, 'week of ' + day);
    if (ok && !code) { await sleep(3000); merge(await grab()); }
    // 2) the week before (7-day call-out/NCNS lookback, most recent route type)
    if (ok && !code) { await tab.navigate(weekUrl(L.addDays(day, -7))); const ok2 = await waitFor(x => x.rosterHits >= 1, 'previous week'); if (ok2 && !code) { await sleep(3000); merge(await grab()); } else if (!code) log('previous week not read; continuing with one week'); }
    await tab.close(); tab = null;
    if (code) return;
    const capd = Object.keys(merged.people).length ? merged : null;
    if (!capd || !Object.keys(capd.people).length) { log('CAPTURE FAILED: no roster was read'); code = 3; return; }
    if (!capd.buckets[day]) log('NOTE: no work-bucket counts for ' + day + ' (route counts will be typed by dispatch)');
    const people = Object.values(capd.people).filter(p => p.sa === L.STATIONS[st].sa || !p.sa);
    const out = { station: st, day, capturedAt: Date.now(), weeks: capd.weeks, people, buckets: capd.buckets[day] || null, bucketsAll: capd.buckets, shiftDefs: capd.shiftDefs };
    const f = path.join(L.runDir(day), 'cortex-' + st + '.json'); L.writeJson(f, out);
    const onDay = people.filter(p => (p.shifts[day] || []).length || (p.res[day] || []).length).length;
    const offered = (out.buckets || []).reduce((n, b) => n + b.offered, 0);
    log('CAPTURED ' + st + ' for ' + day + ': ' + people.length + ' people, ' + onDay + ' with a shift or block that day, ' + (out.buckets || []).length + ' work buckets (' + offered + ' blocks offered) -> ' + path.relative(L.ROOT, f));
  } catch (e) { log('capture failed: ' + e.message); code = code || 3; }
  finally {
    try { if (tab) await tab.close(); } catch (e) {}
    try { if (br) br.ws.close(); } catch (e) {}
    try { log(lock('release')); } catch (e) { log('lock release failed: ' + e.message); }
    process.exitCode = code;
  }
})();
