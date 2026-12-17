'use strict';
// Rivian FleetOS charge read for the EDV map. READ-ONLY DOM read of the vehicle tracker with Grok's collect-fleetos.js
// (+ fix-fleetos-rows.js). Reads only Name/VIN last 6, Distance to Empty, State of Charge, Charging Status, Last Contact.
// Never reads GPS or mileage, never clicks (no charging start/stop, filters left as they are).
const fs = require('fs'), path = require('path');
const { LEGACY } = require('./config');
const PIPE = path.join(LEGACY, 'edv-map', 'pipeline');
const COLLECT = fs.readFileSync(path.join(PIPE, 'collect-fleetos.js'), 'utf8').replace(/\s*;?\s*$/, '');
const FIX = require(path.join(PIPE, 'fix-fleetos-rows.js'));
const TRACKER = 'https://business.rivian.com/vehicles/tracker';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function onTracker(u) { try { const x = new URL(u); return x.host === new URL(TRACKER).host && /^\/vehicles/.test(x.pathname); } catch (e) { return false; } }

// -> { ok, rows, readAt, showing, partial, reason }
async function readCharge(browser, { url = TRACKER, maxMs = 60000, pollMs = 1000 } = {}) {
  const tab = await browser.openTab();
  try {
    await tab.goto(url);
    const t0 = Date.now(); let last = null;
    for (;;) {
      await sleep(pollMs);
      if (!onTracker(tab.url()) && Date.now() - t0 > 5000) return { ok: false, reason: 'FleetOS sign-in needed' };
      const ready = await tab.evaluate(`(() => { const m = document.body && document.body.innerText.match(/Showing\\s+(\\d+)(?:\\s*\\/\\s*(\\d+))?\\s+vehicles/i);
        return m && document.querySelectorAll('[role=row]').length > 1 ? +(m[2] || m[1]) : null; })()`).catch(() => null);
      if (ready) { await sleep(1500); break; }
      if (Date.now() - t0 > maxMs) return { ok: false, reason: 'FleetOS vehicle list did not load' };
    }
    const o = JSON.parse(await tab.evaluate(COLLECT));
    if (o.error) return { ok: false, reason: 'FleetOS: ' + o.error };
    const fx = FIX.fix(o), rows = fx.rows || [];
    if (!rows.length) return { ok: false, reason: 'FleetOS: no vehicle rows read' };
    const partial = o.showing != null && rows.length < o.showing;
    return { ok: true, rows, readAt: o.readAt, showing: o.showing, partial };
  } catch (e) { return { ok: false, reason: 'FleetOS read failed: ' + e.message }; }
  finally { await tab.close(); }
}
module.exports = { readCharge, TRACKER, onTracker };
