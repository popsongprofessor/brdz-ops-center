#!/usr/bin/env node
/* READ-ONLY Cortex discovery for the Pickup / First-leg(hub) / CDF reminder tool.
   Opens its own tab in the shared box Chrome, watches Cortex's own route-details responses (never calls signed APIs, never clicks Save/Assign),
   and records ONLY stop/task TYPE strings, key names and counts (no names, addresses or phones). Uses the shared browser lock; releases it in finally.
   node pipeline/discover-cortex-tasks.js DII5 [maxRoutes=12] [maxMin=5] */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const CDP = require('/workspace/ops-center-build/cdp/cdp-lib.js');
const LOCKJS = '/workspace/brdz-discord-efficiency/scripts/browser-lock.js';
const st = process.argv[2] || 'DII5', maxRoutes = +(process.argv[3] || 12), maxMin = +(process.argv[4] || 5);
const SA = { DII5: 'ee398185-5f7b-4242-b63b-7defc3651b01', DII4: '010acaed-66b1-44e8-983f-2165ee4604e3' };
const TZ = { DII5: 'America/New_York', DII4: 'America/Chicago' };
const day = process.env.PC_DAY || new Intl.DateTimeFormat('en-CA', { timeZone: TZ[st] }).format(new Date());
const sleep = ms => new Promise(r => setTimeout(r, ms));
const JOB = 'pickup-cdf-discover-' + st;
const lock = (c, extra) => cp.execFileSync('node', [LOCKJS, c, '--job', JOB].concat(extra || []), { encoding: 'utf8' });
(async () => {
  console.log(lock('acquire', ['--wait-min', '6']).trim());
  let br, tab;
  try {
    br = await CDP.connect({});
    tab = await br.openTab();
    const sniff = fs.readFileSync(path.join(__dirname, 'discover-sniffer.js'), 'utf8');
    const cap = fs.readFileSync('/workspace/ops-center-build/late-rts/pipeline/capture-onroad.js', 'utf8');
    await tab.addInit('window.__lrNoDownload = true;\n' + sniff + '\n' + cap);
    await tab.navigate('https://logistics.amazon.com/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=' + day + '&serviceAreaId=' + SA[st]);
    const t0 = Date.now(); let n = 0;
    while (Date.now() - t0 < maxMin * 60000) {
      await sleep(4000);
      const href = await tab.url(); if (/signin|\/ap\//i.test(href)) { console.log('SIGNIN needed; stopping'); break; }
      n = +(await tab.evaluate('window.__pcSniff ? Object.keys(window.__pcSniff.routes).length : 0', 8000).catch(() => 0)) || 0;
      if (n >= maxRoutes) break;
    }
    await tab.evaluate('window.__lrLiveStop && window.__lrLiveStop()', 8000).catch(() => {});
    const out = await tab.evaluate('JSON.stringify(window.__pcSniff || null)', 20000);
    await tab.evaluate('window.__lrLiveCleanup && window.__lrLiveCleanup(); delete window.__pcSniff; "ok"', 8000).catch(() => {});
    const file = path.join(__dirname, '..', 'discovery', 'cortex-tasks-' + st + '-' + day + '.json');
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, out || 'null');
    console.log('routes with details: ' + n + '  -> ' + file);
  } finally {
    try { if (tab) await tab.close(); } catch (e) {}
    try { if (br) br.ws.close(); } catch (e) {}
    try { console.log(lock('release').trim()); } catch (e) { console.log('release failed: ' + e.message); }
  }
})().catch(e => { console.error('discover failed: ' + e.message); process.exitCode = 1; });
