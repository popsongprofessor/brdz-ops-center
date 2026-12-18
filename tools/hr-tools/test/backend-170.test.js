// node test/backend-170.test.js — Code.gs 1.7.0 (collector polling instead of Grok webhooks), on the in-memory Apps Script mocks.
const assert = require('assert');
const { load } = require('./load-backend');
let pass = 0, fail = 0; const out = [];
function t(name, fn) { try { fn(); pass++; out.push('ok  ' + name); } catch (e) { fail++; out.push('FAIL ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 2).join(' ')); } }
const KEY = 'REPLACE_ME_OTHER_KEY_2';
const T0 = new Date('2026-12-18T16:00:00-05:00');

t('1.7.0 robotWork needs the robot key and reports the scan state', () => {
  const g = load({ now: T0, props: { SWAP_SCAN_WEBHOOK_URL: 'poll' } });
  assert.strictEqual(g.post({ action: 'robotWork' }).error, 'auth');
  const r = g.post({ action: 'robotWork', robotKey: KEY });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.version, '1.7.0'); assert.strictEqual(r.scan.state, 'idle');
});
t('1.7.0 SWAP_SCAN_WEBHOOK_URL=poll: the button sets running without calling out; robotWork sees it; reportSwapScan clears it', () => {
  const g = load({ now: T0, props: { SWAP_SCAN_WEBHOOK_URL: 'poll' } });
  const b = g.post({ action: 'triggerSwapScan', who: 'Sam' });
  assert.strictEqual(b.ok, true, JSON.stringify(b)); assert.strictEqual(b.status, 'running');
  assert.strictEqual(g.post({ action: 'robotWork', robotKey: KEY }).scan.state, 'running');
  g.post({ action: 'reportSwapScan', robotKey: KEY, newCount: 0, pendingCount: 0, stations: ['DII4', 'DII5'], summary: 'DII4: 0 new · DII5: 0 new' });
  assert.strictEqual(g.post({ action: 'robotWork', robotKey: KEY }).scan.state, 'idle');
});
console.log(out.join('\n')); console.log(`${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
