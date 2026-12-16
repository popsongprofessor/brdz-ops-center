#!/usr/bin/env node
/* DVIC texts: the daily private PERSONAL-phone read from Cortex Administration > Associates. READ-ONLY.
     node pipeline/dvic-associates.js [--force] [--lock-held] [--wait-min 12] [--budget-sec 90]
   Opens its OWN tab in the shared box Chrome (DevTools port), injects pipeline/associates-sniffer.js before the page's own code, loads
   https://logistics.amazon.com/workforce?pageId=da_console_associates&station=ALL&companyId=<BRDZ>... (the same page Driver Reminders reads), waits for the associates list,
   reads {tid, name, personal phone, status} for the whole company, closes ONLY its tab, and writes  /home/box/dvic-private/personal-phones-<ET date>.json  (dir 0700, file 0600).
   Takes the shared browser lock itself (job dvic-associates) unless --lock-held says the caller already holds it (the DVIC check does). Never prints a phone number or a name.
   Skips (exit 0, "PHONES OK") when today's file already exists AND is complete (both stations read), unless --force.
   Dec 14 2026 FIX: the Associates page ignores station=ALL in its URL and only requests ONE station (DII5), so the page's own request held only DII5 (181 rows; 7 of 72 active DII4 drivers).
   After the page loads, this script now makes the same read-only GET the page makes (in-page, signed-in session) for station ALL, DII4 and DII5, merges by transporter id, tags each associate with
   its station, and marks the file complete only when all three reads returned rows. A file that is not complete is re-read on the next call (8-minute backoff), never trusted as "the list".
   After a good read the same list is merged into Pace Check's private day files (counts only printed; skipped in tests).
   Exit: 0 ok  3 read failed (no rows / no names)  4 lock timeout  5 Cortex sign-in needed  6 tried less than 8 minutes ago (retry later). */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const S = require('../sender/store.js'), L = S.L;
const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true); };
const ORIGIN = 'https://logistics.amazon.com', CO = '46b0bb24-be3c-42d9-8fac-125a799bfdd8';
const URL_ASSOC = ORIGIN + '/workforce?pageId=da_console_associates&station=ALL&companyId=' + CO + '&tabId=da-console-associates-tab';
const LOCKJS = process.env.DVIC_LOCKJS || '/workspace/brdz-discord-efficiency/scripts/browser-lock.js', JOB = 'dvic-associates';
const CDPLIB = process.env.DVIC_CDP_LIB || '/workspace/ops-center-build/cdp/cdp-lib.js';
const STATIONS = ['ALL', 'DII4', 'DII5'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...m) => console.log(new Date().toISOString().slice(11, 19) + 'Z', ...m);
const signin = href => { try { const u = new URL(href); return u.host !== new URL(ORIGIN).host || /signin|\/ap\/|login/i.test(u.pathname); } catch (e) { return false; } };
const lock = (c, x) => cp.execFileSync('node', [LOCKJS, c, '--job', JOB].concat(x || []), { encoding: 'utf8' }).trim();
(async () => {
  const now = L.nowMs(), day = S.etDay(now), fname = 'personal-phones-' + day + '.json';
  const have = S.readJson(fname, null);
  if (have && have.associates && have.associates.length && have.complete === true && !opt('force', false)) { console.log('PHONES OK: today\'s private file already exists (' + have.associates.length + ' associates, read ' + new Date(have.updatedAt).toISOString().slice(11, 16) + 'Z)'); return; }
  const att = S.readJson('associates-attempt-' + day + '.json', { last: 0, n: 0 });
  if (!opt('force', false) && att.last && now - att.last < 8 * 60000) { console.log('PHONES RETRY LATER: the last read attempt was ' + Math.round((now - att.last) / 60000) + ' min ago'); process.exitCode = 6; return; }
  const ownLock = !opt('lock-held', false);
  if (ownLock) { try { log(lock('acquire', ['--wait-min', String(+opt('wait-min', 12))])); } catch (e) { log('LOCK TIMEOUT: another browser job held the lock'); process.exitCode = 4; return; } }
  let br = null, tab = null, code = 0;
  try {
    S.writeJson('associates-attempt-' + day + '.json', { last: now, n: att.n + 1 });
    const CDP = require(CDPLIB);
    br = await CDP.connect({});
    tab = await br.openTab();
    await tab.addInit(fs.readFileSync(path.join(__dirname, 'associates-sniffer.js'), 'utf8'));
    await tab.navigate(URL_ASSOC);
    const end = Date.now() + (+opt('budget-sec', 90)) * 1000; let seen = false;
    while (Date.now() < end) {
      await sleep(+process.env.DVIC_POLL_MS || 2000);
      const href = await tab.url(); if (href && signin(href)) { log('SIGNIN NEEDED: Cortex is not signed in in the box Chrome'); code = 5; break; }
      const v = await tab.evaluate('window.__dvAssocSeen ? window.__dvAssocSeen() : null', 8000).catch(() => null);
      if (v && JSON.parse(v).seen) { seen = true; await sleep(+process.env.DVIC_SETTLE_MS || 2500); break; }
    }
    let data = null, loadFailed = false;
    if (!code && seen) { await tab.evaluate('window.__dvAssocLoad(' + JSON.stringify(CO) + ',' + JSON.stringify(STATIONS) + ')', 90000).catch(() => { loadFailed = true; }); }
    if (!code) { const v = await tab.evaluate('window.__dvAssoc ? window.__dvAssoc() : null', 30000).catch(() => null); data = v ? JSON.parse(v) : null; }
    await tab.evaluate('window.__dvAssocCleanup && window.__dvAssocCleanup()', 8000).catch(() => {});
    await tab.close(); tab = null;
    if (code) return;
    if (!seen || !data || !data.rows) { log('READ FAILED: the Associates list did not load'); code = 3; return; }
    const list = (data.associates || []).filter(x => x.tid);
    const named = list.filter(x => x.name), withPhone = named.filter(x => S.normalizePhone(x.phone));
    if (!named.length) { log('READ FAILED: ' + data.rows + ' rows but no name field was found. Row field names: ' + (data.keys || []).join(',')); code = 3; return; }
    const associates = withPhone.map(x => ({ tid: x.tid, name: x.name, phone: S.normalizePhone(x.phone), status: x.status || '', station: x.station || '' }));
    const fx = data.fetched || {}, stations = {};
    ['DII4', 'DII5'].forEach(st => { const all = list.filter(x => x.station === st); stations[st] = { associates: all.length, withPhone: associates.filter(x => x.station === st).length }; });
    const complete = !loadFailed && STATIONS.every(st => fx[st] && fx[st].ok && fx[st].n > 0) && list.length >= fx.ALL.n;
    S.writeJson(fname, { day, updatedAt: now, rows: data.rows, complete, stations, associates });
    log('PHONES READ: ' + data.rows + ' associate rows, ' + named.length + ' with a name, ' + associates.length + ' with a usable personal phone (private file, mode 600); '
      + ['DII4', 'DII5'].map(st => st + ' ' + stations[st].associates + ' associates / ' + stations[st].withPhone + ' with a phone').join(', ') + '; ' + (complete ? 'COMPLETE (all stations read)' : 'INCOMPLETE (a station read failed: ' + STATIONS.filter(st => !(fx[st] && fx[st].ok && fx[st].n > 0)).join(',') + '); it will be re-read on the next call'));
    if (!process.env.DVIC_PRIVATE && !process.env.DVIC_NO_PACE_STASH) {   // Pace Check's private day files (by transporter id): best effort, counts only
      const tf = path.join(S.dir(), '.pace-stash-' + process.pid + '.tmp');
      try {
        const byTid = {}; associates.forEach(x => { byTid[x.tid] = x.phone; });
        fs.writeFileSync(tf, JSON.stringify({ byTid }), { mode: 0o600 });
        ['DII5', 'DII4'].forEach(st => { const sr = cp.spawnSync('node', ['/workspace/ops-center-build/pace-check/sender/stash-phones.js', 'personal', st, tf], { encoding: 'utf8', timeout: 20000 }); log('PACE-CHECK ' + (String(sr.stdout || sr.stderr || '').trim().split('\n').pop() || ('stash exit ' + sr.status))); });
      } catch (e) { log('PACE-CHECK stash skipped: ' + S.scrub(e.message, 60)); } finally { try { fs.unlinkSync(tf); } catch (e) {} }
    }
  } catch (e) { log('READ FAILED: ' + S.scrub(e.message, 100)); code = code || 3; }
  finally {
    try { if (tab) await tab.close(); } catch (e) {}
    try { if (br) await br.close(); } catch (e) {}
    if (ownLock) { try { log(lock('release')); } catch (e) { log('lock release failed'); } }
    process.exitCode = code;
  }
})();
