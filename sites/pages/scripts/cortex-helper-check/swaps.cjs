// Checks the Step 3 swap mode of cortex-helper.js on a fake morning page.
// Run: node scripts/cortex-helper-check/swaps.cjs src/tools/dispatch-board/cortex-helper.js
const { chromium } = require('playwright'); const fs = require('fs');
(async () => { const b = await chromium.launch(); const p = await b.newPage(); p.on('pageerror', (e) => console.log('PAGEERR', e.message));
  await p.goto('file://' + require('path').join(__dirname, 'fake-swaps.html') + '?date=2026-12-18');
  await p.evaluate(() => { window.__BRDZ_PAYLOAD = { app: 'brdz-swaps', v: 1, station: 'DII5', date: '2026-12-18', rows: [
    { route: 'CX1', from: 'Old Driver', to: 'Ana Alpha' }, { route: 'CX2', from: 'Somebody Else', to: 'Cy Gamma' }, { route: 'CX3', from: 'Ben Beta', to: 'Dee Delta' }, { route: 'CX9', from: 'X', to: 'Ana Alpha' }] }; });
  await p.addScriptTag({ content: fs.readFileSync(process.argv[2], 'utf8') });
  await p.waitForFunction(() => !window.__brdzRosterRunning, null, { timeout: 60000 });
  console.log(await p.evaluate(() => document.getElementById('brdz-status').textContent));
  console.log(await p.evaluate(() => Array.from(document.querySelectorAll('#brdz-log li')).map((l) => l.textContent).join('\n')));
  console.log(await p.evaluate(() => Array.from(document.querySelectorAll('tr')).map((t) => t.children[0].textContent + '=' + (t.querySelector('[mdn-select-value]') || {}).textContent).join(' | ')));
  await b.close(); })();
