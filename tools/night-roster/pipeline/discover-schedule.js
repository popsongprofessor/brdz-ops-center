#!/usr/bin/env node
/* One-off READ-ONLY discovery: which JSON endpoints the Cortex scheduling pages call (paths + key shapes only, no values).
   node pipeline/discover-schedule.js DII5 2026-12-12 [path]   Holds the shared browser lock; always releases it. Never clicks anything. */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const st = process.argv[2], day = process.argv[3], pth = process.argv[4] || '/scheduling/calendar-view/day';
const SA = { DII5: 'ee398185-5f7b-4242-b63b-7defc3651b01', DII4: '010acaed-66b1-44e8-983f-2165ee4604e3' };
const LOCKJS = '/workspace/brdz-discord-efficiency/scripts/browser-lock.js', JOB = 'night-roster-discover';
const lock = (c, x) => cp.execFileSync('node', [LOCKJS, c, '--job', JOB].concat(x || []), { encoding: 'utf8' }).trim();
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  console.log(lock('acquire', ['--wait-min', '5']));
  let br, tab;
  try {
    const CDP = require('/workspace/ops-center-build/cdp/cdp-lib.js');
    br = await CDP.connect({}); tab = await br.openTab();
    await tab.addInit(fs.readFileSync(path.join(__dirname, 'discover-sniffer.js'), 'utf8'));
    await tab.navigate('https://logistics.amazon.com' + pth + '?date=' + day + '&serviceAreaId=' + SA[st]);
    await sleep(25000);
    const href = await tab.url(); console.log('at', String(href).replace(/\?.*/, ''));
    const v = await tab.evaluate('JSON.stringify(window.__nrDisc || null)', 15000);
    const out = path.join(__dirname, '..', 'discovery', 'disc-' + st + '-' + pth.replace(/\W+/g, '_') + '.json'); fs.writeFileSync(out, v || 'null');
    const o = JSON.parse(v || 'null'); console.log(o ? Object.keys(o.urls).join('\n') : 'nothing');
    await tab.evaluate('delete window.__nrDisc; "ok"', 5000).catch(() => {});
  } catch (e) { console.log('failed: ' + e.message); process.exitCode = 3; }
  finally { try { if (tab) await tab.close(); } catch (e) {} try { if (br) br.ws.close(); } catch (e) {} console.log(lock('release')); }
})();
