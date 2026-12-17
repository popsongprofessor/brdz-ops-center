'use strict';
// Night-before roster pull (Dispatch Board / Rostering). Grok: tools/night-roster (capture-roster.js + capture-sniffer.js + compile.js).
// From 5:15 PM station-local every 5 min to 7:00 PM: open tomorrow's Cortex Scheduling calendar week (and the week before, for the
// 7-day call-out lookback) with Grok's sniffer installed before Cortex's code. It only listens to the page's own responses
// (rosters, work-buckets, shift list); nothing is clicked. Emails, phones and employee ids are dropped inside the page.
// compile.js buildInputs() turns that into one RosterInputs row (same packed format as Grok's), written only when the
// content changed since the last write (so a rerun of Amazon's count updates the row; an unchanged evening writes once).
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { STATIONS, SHEETS, VAN_AFFINITY, env } = require('../config');
const { parts } = require('../time');
const NR = path.join(VAN_AFFINITY, '..', 'night-roster');
const NL = require(path.join(NR, 'pipeline', 'lib.js'));
const { buildInputs } = require(path.join(NR, 'pipeline', 'compile.js'));
const SNIFFER = fs.readFileSync(path.join(NR, 'pipeline', 'capture-sniffer.js'), 'utf8');
const ORIGIN = 'https://logistics.amazon.com';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const weekUrl = (st, d, origin = ORIGIN) => `${origin}/scheduling/calendar-view/week?date=${d}&serviceAreaId=${STATIONS[st].sa}`;

async function captureWeek(browser, url, ok, { budgetMs, pollMs }) {
  const tab = await browser.openTab({ initScript: SNIFFER });
  try {
    await tab.goto(url);
    const t0 = Date.now();
    for (;;) {
      await sleep(pollMs);
      if (tab.signInWall()) return { signIn: true };
      let s = null; try { s = JSON.parse(await tab.evaluate('window.__nrState ? window.__nrState() : null')); } catch (e) {}
      if (s && ok(s)) { await sleep(Math.min(3000, pollMs * 3)); break; }
      if (Date.now() - t0 > budgetMs) return { timeout: true, state: s };
    }
    return { cap: JSON.parse(await tab.evaluate('window.__nrExport()')) };
  } finally { await tab.close(); }
}

// Same merge as capture-roster.js
function merge(into, c) {
  if (!c) return; Object.assign(into.weeks, c.weeks); Object.assign(into.shiftDefs, c.shiftDefs);
  Object.keys(c.buckets).forEach(k => { if (!into.buckets[k]) into.buckets[k] = c.buckets[k]; });
  Object.values(c.people).forEach(p => { const m = into.people[p.id]; if (!m) into.people[p.id] = p; else { Object.assign(m.shifts, p.shifts); Object.assign(m.res, p.res); } });
}
const fingerprint = inp => crypto.createHash('sha1').update(JSON.stringify({ c: inp.counts, t: inp.countsByType, d: inp.drivers, n: inp.notScheduled, r: inp.routes && [inp.routes.fp, inp.routes.rosterFp, inp.routes.total] })).digest('hex');

async function run({ browser, sink, station: st, log = () => {}, dataDir = env('DATA_DIR', '/tmp'), now = Date.now(), day, origin, budgetMs = 6 * 60000, pollMs = 2500 }) {
  day = day || NL.addDays(parts(now, STATIONS[st].tz).date, 1);
  const merged = { people: {}, buckets: {}, shiftDefs: {}, weeks: {} };
  const w1 = await captureWeek(browser, weekUrl(st, day, origin), s => s.rosterHits >= 1 && s.bucketDays.indexOf(day) >= 0, { budgetMs, pollMs });
  if (w1.signIn) { log(`roster ${st}: Cortex sign-in needed`); return { signIn: true }; }
  if (w1.timeout && !(w1.state && w1.state.rosterHits)) { log(`roster ${st}: no roster read for ${day}`); return { error: 'no roster' }; }
  if (w1.cap) merge(merged, w1.cap);
  const w2 = await captureWeek(browser, weekUrl(st, NL.addDays(day, -7), origin), s => s.rosterHits >= 1, { budgetMs: Math.min(budgetMs, 120000), pollMs });
  if (w2.cap) merge(merged, w2.cap); else log(`roster ${st}: previous week not read; continuing without the 7-day lookback`);
  const people = Object.values(merged.people).filter(p => p.sa === STATIONS[st].sa || !p.sa);
  if (!people.length) { log(`roster ${st}: capture empty`); return { error: 'empty' }; }
  const cap = { station: st, day, capturedAt: now, weeks: merged.weeks, people, buckets: merged.buckets[day] || null, bucketsAll: merged.buckets, shiftDefs: merged.shiftDefs };
  // pace history (Late RTS Data > PaceHistory) and van history (Van Affinity Data > VanHistory), read-only; missing = empty
  let pace = [], van = [['date']];
  try { pace = (await sink.read(SHEETS.lateRts, 'PaceHistory')).slice(1); } catch (e) { log(`roster ${st}: PaceHistory not read (${e.message})`); }
  try { const v = await sink.read(SHEETS.vanAffinity, 'VanHistory'); if (v.length) van = v; } catch (e) { log(`roster ${st}: VanHistory not read (${e.message})`); }
  const sf = path.join(dataDir, 'roster', `state-${st}-${day}.json`); let state = {};
  try { state = JSON.parse(fs.readFileSync(sf, 'utf8')); } catch (e) {}
  const inp = buildInputs(st, day, cap, pace, van, now, state.routes || null);
  // Dispatch Board matches LifetimeRoutes on transporter id: add d.tid (Cortex driverPersonId = transporter id) when the name is unique.
  const byName = {}; people.forEach(p => { const n = String(p.name).replace(/\s+/g, ' ').trim(); (byName[n] = byName[n] || []).push(p.id); });
  inp.drivers.forEach(d => { const ids = byName[d.name]; if (ids && ids.length === 1) d.tid = String(ids[0]).toUpperCase(); });
  const fp = fingerprint(inp), b = t => inp.drivers.filter(d => d.block === t).length, c = inp.counts;
  const summary = `${inp.drivers.length} scheduled (${b('Driver')} Driver, ${b('C0')} C0, ${b('LD')} LD, ${b('ORE')} ORE, ${b('BUD')} BUD); routes EDV ${c.edv}, Gas ${c.gas}, Nursery ${c.nursery}, ORE ${c.ore}; ${inp.notScheduled.callOut.length} called out`;
  if (fp === state.fp) { log(`roster ${st} ${day}: unchanged (${summary})`); return { unchanged: true }; }
  const row = NL.packRow([st, inp.date, day, String(inp.compiledAt), 'ok'], inp, 4);
  await sink.write(SHEETS.lateRts, [{ op: 'upsertRow', tab: 'RosterInputs', keyCols: [0, 2], keys: [st, day], row }], `roster-${st}`);
  fs.mkdirSync(path.dirname(sf), { recursive: true, mode: 0o700 });
  fs.writeFileSync(sf, JSON.stringify({ fp, routes: inp.routes, writtenAt: now }), { mode: 0o600 });
  log(`roster ${st} ${day}: ${state.fp ? 'CHANGED, rewritten' : 'written'}: ${summary}`);
  return { row, inputs: inp, changed: !!state.fp };
}
module.exports = { run, fingerprint, weekUrl };
