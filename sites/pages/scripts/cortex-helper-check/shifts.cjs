// Checks the Step 3 VTO/BUD shift mode of cortex-helper.js on a fake Cortex Scheduling page (served at a fake URL, never the network).
// Run: node scripts/cortex-helper-check/shifts.cjs src/tools/dispatch-board/cortex-helper.js
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
(async () => { const b = await chromium.launch(); const p = await b.newPage(); p.on('pageerror', (e) => console.log('PAGEERR', e.message));
  await p.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(__dirname, 'fake-schedule.html'), 'utf8') }));
  await p.goto('https://cortex.fake.test/scheduling/calendar-view/week?date=2026-12-19');
  await p.evaluate(() => { window.__BRDZ_PAYLOAD = { app: 'brdz-shifts', v: 1, station: 'DII5', date: '2026-12-19', rows: [
    { name: 'Ana Alpha', kind: 'VTO' }, { name: 'Ben Beta', kind: 'BUD' }, { name: 'Cy Gamma', kind: 'VTO' }, { name: 'Dee Delta', kind: 'VTO' }, { name: 'Eve Echo', kind: 'BUD' }, { name: 'Zed Nobody', kind: 'VTO' }] }; });
  await p.addScriptTag({ content: fs.readFileSync(process.argv[2], 'utf8') });
  await p.waitForSelector('#brdz-roster-panel button:has-text("Go: apply")', { timeout: 30000 });
  console.log('BEFORE GO:', await p.evaluate(() => JSON.stringify(window.__log)));
  console.log(await p.evaluate(() => Array.from(document.querySelectorAll('#brdz-log li')).map((l) => l.textContent).join('\n')));
  await p.click('#brdz-roster-panel button:has-text("Go: apply")');
  await p.waitForFunction(() => !window.__brdzRosterRunning, null, { timeout: 60000 });
  console.log('STATUS:', await p.evaluate(() => document.getElementById('brdz-status').textContent));
  console.log(await p.evaluate(() => Array.from(document.querySelectorAll('#brdz-log li')).slice(-4).map((l) => l.textContent).join('\n')));
  console.log('ACTIONS:', await p.evaluate(() => JSON.stringify(window.__log)), await p.evaluate(() => JSON.stringify(window.__state)));
  await b.close(); })();
