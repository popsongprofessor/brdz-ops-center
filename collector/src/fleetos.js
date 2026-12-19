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
// Showing "25 / 53": the second number is the whole fleet. The collector script takes the first number when there is no slash.
// Signature of the page shown: the pager's "26-50 of 53" counter plus the first data row (live cells are role=cell, not gridcell).
const FIRST_ROW = `(() => { const t = (document.body.innerText || '').replace(/\\s+/g, ' '); const c = t.match(/\\d+\\s*[-\u2013\u2014]\\s*\\d+\\s+of\\s+\\d+/i);
  const r = document.querySelector('[role=row][data-id]') || Array.from(document.querySelectorAll('[role=row]')).find(x => x.querySelector('[role=gridcell],[role=cell]'));
  return (c ? c[0] : '') + '|' + (r ? (r.getAttribute('data-id') || '') + ':' + (r.innerText || r.textContent || '').replace(/\\s+/g, ' ').slice(0, 80) : ''); })()`;
// Whole-fleet count from "Showing 25 / 53 vehicles" (also "of"), read from the page itself; null if not shown.
const TOTAL = `(() => { const t = (document.body.innerText || '') + ' ' + (document.body.textContent || ''); const m = t.replace(/\\s+/g, ' ').match(/Showing\\s*(\\d+)\\s*(?:\\/|of)\\s*(\\d+)/i) || t.match(/Showing\\s*(\\d+)\\s*vehicles/i); return m ? +(m[2] || m[1]) : null; })()`;
const NEXT_PAGE = `(() => { const b = document.querySelector('button[aria-label="Go to next page"], button[aria-label="Next page"], button[title="Go to next page"]');
  if (!b || b.disabled || b.getAttribute('aria-disabled') === 'true') return false; b.click(); return true; })()`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Real mouse click on the grid's own "Go to next page" arrow (FleetOS ignores a script click). Page navigation only.
async function nextPage(tab) {
  const page = tab.page;
  if (!page || !page.locator) return tab.evaluate(NEXT_PAGE).catch(() => false);
  const b = page.locator('button[aria-label="Go to next page"], button[aria-label="Next page"], button[title="Go to next page"]').first();
  try {
    if (!(await b.count()) || !(await b.isEnabled())) return false;
    await b.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
    await b.click({ timeout: 10000 });
    return true;
  } catch (e) { return false; }
}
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
    // FleetOS shows 25 vans per page ("Showing 25 / 53 vehicles"): read a page, press the grid's own "next page" arrow
    // (page navigation only, no setting is changed), repeat. Rows are keyed by VIN last 6, so a page read twice adds nothing.
    const byVin = {}; let readAt = null, showing = null, pages = 0, stop = 'done'; const perPage = [];
    for (let page = 0; page < 10; page++) {
      const before = await tab.evaluate(FIRST_ROW).catch(() => '');
      let o, added = 0;
      // A page can still hold the previous page's rows for a moment after the first row changes: if it adds no new van, look again (up to 3 times).
      for (let tries = 0; tries < 4; tries++) {
        o = JSON.parse(await tab.evaluate(COLLECT));
        if (o.error) break;
        const n0 = Object.keys(byVin).length; (FIX.fix(o).rows || []).forEach(r => { byVin[r.vin6 || r.name] = r; }); added = Object.keys(byVin).length - n0;
        if (added || !page) break;
        await sleep(1500);
      }
      if (o.error) { if (page) break; return { ok: false, reason: 'FleetOS: ' + o.error }; }
      perPage.push(added); pages++;
      readAt = readAt || o.readAt; showing = (await tab.evaluate(TOTAL).catch(() => null)) || o.showing || showing;
      if (showing != null && Object.keys(byVin).length >= showing) break;
      const moved = await nextPage(tab);
      if (!moved) { stop = 'next-page button not clickable'; break; }
      let changed = false;
      for (let i = 0; i < 30 && !changed; i++) { await sleep(500); changed = (await tab.evaluate(FIRST_ROW).catch(() => before)) !== before; }
      if (!changed) { stop = 'page did not change after next-page click'; break; }
      await sleep(800);
    }
    const rows = Object.values(byVin);
    if (!rows.length) return { ok: false, reason: 'FleetOS: no vehicle rows read' };
    const partial = showing != null && rows.length < showing;
    return { ok: true, rows, readAt, showing, partial, pages, perPage, stop: partial ? stop : 'done' };
  } catch (e) { return { ok: false, reason: 'FleetOS read failed: ' + e.message }; }
  finally { await tab.close(); }
}
// Keeps the FleetOS session alive between morning reads: opens the tracker, waits for it to load, closes. Clicks nothing.
async function touch(browser, { url = TRACKER, waitMs = 20000 } = {}) {
  const tab = await browser.openTab();
  try { await tab.goto(url); await sleep(waitMs); return { ok: onTracker(tab.url()) }; }
  finally { await tab.close(); }
}
module.exports = { readCharge, touch, TRACKER, onTracker };
